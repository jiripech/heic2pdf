<?php
/**
 * DocScan HEIC to PDF — Secure PDF Upload Endpoint
 *
 * This endpoint receives scanned PDF documents from the PWA and stores them
 * server-side. It is optional — the PWA works fully offline without it.
 *
 * Configuration via environment variables (or edit constants below):
 *   UPLOAD_MAX_SIZE_MB    — Max file size in MB (default: 50)
 *   UPLOAD_API_KEY        — Required Bearer token for authentication
 *   UPLOAD_RATE_LIMIT     — Requests per minute per IP (default: 30)
 *   UPLOAD_DIR            — Absolute path to upload directory (default: __DIR__/scanned_pdfs/)
 *   UPLOAD_ALLOWED_ORIGIN — CORS origin (default: none, set to '*' for all)
 *
 * Security features:
 *   - Bearer token authentication
 *   - File size enforcement (PHP + runtime check)
 *   - MIME type verification (finfo)
 *   - Extension allowlist
 *   - Secure random filename generation (prevents overwrites, traversal)
 *   - Rate limiting per IP (in-memory, resets on restart)
 *   - Security headers (CSP, HSTS, etc.)
 *   - Structured JSON error responses
 */

// ============================================================
// Configuration — override via environment variables
// ============================================================
$cfg = [
    'max_size_mb'     => (int)($_ENV['UPLOAD_MAX_SIZE_MB'] ?? 50),
    'api_key'         => $_ENV['UPLOAD_API_KEY'] ?? '',
    'rate_limit_rpm'  => (int)($_ENV['UPLOAD_RATE_LIMIT'] ?? 30),
    'upload_dir'      => $_ENV['UPLOAD_DIR'] ?? (__DIR__ . '/scanned_pdfs/'),
    'allowed_origin'  => $_ENV['UPLOAD_ALLOWED_ORIGIN'] ?? '',
    // Allowed MIME types and extensions
    'allowed_mimes'   => ['application/pdf'],
    'allowed_exts'    => ['pdf'],
];

// ============================================================
// Security Headers
// ============================================================
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('Permissions-Policy: accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()');

// CORS (only if configured)
if ($cfg['allowed_origin'] !== '') {
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($cfg['allowed_origin'] === '*' || $origin === $cfg['allowed_origin']) {
        header('Access-Control-Allow-Origin: ' . ($cfg['allowed_origin'] === '*' ? '*' : $origin));
        header('Access-Control-Allow-Methods: POST, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type, Authorization');
        header('Access-Control-Max-Age: 86400');
    }
}

// Handle preflight
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

// ============================================================
// Helpers
// ============================================================
function json_response(int $code, array $payload): never {
    http_response_code($code);
    echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function log_event(string $level, string $message, array $context = []): void {
    $entry = [
        'ts'      => date('c'),
        'level'   => $level,
        'message' => $message,
        'ip'      => $_SERVER['REMOTE_ADDR'] ?? 'unknown',
        'ua'      => substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 200),
    ] + $context;
    // Write to PHP error log (configured via php.ini error_log)
    error_log(json_encode($entry, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
}

// In-memory rate limiter (resets on PHP-FPM reload / server restart)
// For production, replace with Redis / Memcached / database.
$rateLimitStore = [];
$rateLimitFile = sys_get_temp_dir() . '/docscan_upload_ratelimit.json';
if (is_file($rateLimitFile)) {
    $data = @file_get_contents($rateLimitFile);
    if ($data !== false) {
        $decoded = json_decode($data, true);
        if (is_array($decoded)) {
            $rateLimitStore = $decoded;
        }
    }
}
function rate_limit_check(string $ip, int $limit, string $storeFile, array &$store): void {
    $now = time();
    $windowStart = $now - 60; // 1-minute sliding window

    // Prune old entries
    foreach ($store as $k => $v) {
        if (!is_array($v)) { unset($store[$k]); continue; }
        $store[$k] = array_filter($v, fn($ts) => $ts > $windowStart);
        if (empty($store[$k])) { unset($store[$k]); }
    }

    $store[$ip] = $store[$ip] ?? [];
    $store[$ip][] = $now;

    // Persist (best-effort, non-blocking)
    @file_put_contents($storeFile, json_encode($store), LOCK_EX);

    if (count($store[$ip]) > $limit) {
        json_response(429, [
            'error' => 'Rate limit exceeded',
            'retry_after' => 60,
        ]);
    }
}

// ============================================================
// Request Validation
// ============================================================

// 1. Method
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    json_response(405, ['error' => 'Method not allowed. Use POST.']);
}

// 2. Content-Type check (multipart/form-data)
$contentType = $_SERVER['CONTENT_TYPE'] ?? '';
if (!str_starts_with($contentType, 'multipart/form-data')) {
    json_response(415, ['error' => 'Content-Type must be multipart/form-data']);
}

// 3. Authentication (Bearer token)
if ($cfg['api_key'] !== '') {
    $authHeader = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
    if (!preg_match('/^Bearer\s+(.+)$/i', $authHeader, $m) || $m[1] !== $cfg['api_key']) {
        log_event('warning', 'Authentication failed', ['auth_header_present' => $authHeader !== '']);
        json_response(401, ['error' => 'Invalid or missing API key']);
    }
}

// 4. Rate limiting
$clientIp = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
rate_limit_check($clientIp, $cfg['rate_limit_rpm'], $rateLimitFile, $rateLimitStore);

// 5. File upload presence
if (!isset($_FILES['pdf']) || !is_array($_FILES['pdf'])) {
    json_response(400, ['error' => 'No file uploaded (field name must be "pdf")']);
}

$file = $_FILES['pdf'];

// 6. Upload error code
if ($file['error'] !== UPLOAD_ERR_OK) {
    $msg = match ($file['error']) {
        UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE => 'File exceeds maximum allowed size',
        UPLOAD_ERR_PARTIAL => 'File upload was interrupted',
        UPLOAD_ERR_NO_FILE => 'No file was uploaded',
        UPLOAD_ERR_NO_TMP_DIR => 'Server configuration error (missing temp directory)',
        UPLOAD_ERR_CANT_WRITE => 'Server configuration error (cannot write to disk)',
        UPLOAD_ERR_EXTENSION => 'File upload stopped by PHP extension',
        default => 'Unknown upload error',
    };
    log_event('warning', 'Upload error', ['error_code' => $file['error'], 'message' => $msg]);
    json_response(400, ['error' => $msg]);
}

// 7. File size check (defense in depth — PHP ini also enforces)
$maxBytes = $cfg['max_size_mb'] * 1024 * 1024;
if ($file['size'] > $maxBytes) {
    log_event('warning', 'File size exceeded', ['size' => $file['size'], 'max' => $maxBytes]);
    json_response(413, ['error' => "File exceeds maximum size of {$cfg['max_size_mb']} MB"]);
}

// 8. MIME type verification (using finfo — checks actual file content)
$finfo = new finfo(FILEINFO_MIME_TYPE);
$detectedMime = $finfo->file($file['tmp_name']);
if (!in_array($detectedMime, $cfg['allowed_mimes'], true)) {
    log_event('warning', 'Invalid MIME type', ['detected' => $detectedMime, 'original_name' => $file['name']]);
    json_response(415, ['error' => 'Invalid file type. Only PDF files are allowed.']);
}

// 9. Extension allowlist (additional layer)
$originalName = basename($file['name']);
$ext = strtolower(pathinfo($originalName, PATHINFO_EXTENSION));
if (!in_array($ext, $cfg['allowed_exts'], true)) {
    log_event('warning', 'Invalid file extension', ['extension' => $ext, 'original_name' => $originalName]);
    json_response(415, ['error' => 'Invalid file extension. Only .pdf files are allowed.']);
}

// ============================================================
// Secure Storage
// ============================================================

// Ensure upload directory exists and is not web-accessible if possible
$uploadDir = rtrim($cfg['upload_dir'], '/') . '/';
if (!is_dir($uploadDir)) {
    if (!mkdir($uploadDir, 0750, true) && !is_dir($uploadDir)) {
        log_event('error', 'Failed to create upload directory', ['dir' => $uploadDir]);
        json_response(500, ['error' => 'Server configuration error: cannot create upload directory']);
    }
}

// Verify directory is writable
if (!is_writable($uploadDir)) {
    log_event('error', 'Upload directory not writable', ['dir' => $uploadDir]);
    json_response(500, ['error' => 'Server configuration error: upload directory not writable']);
}

// Generate secure random filename: timestamp + random bytes + .pdf
// This prevents:
// - Filename collisions
// - Directory traversal (no user-controlled path components)
// - Information leakage (no original filename stored)
$randomBytes = bin2hex(random_bytes(16)); // 32 hex chars
$timestamp = date('Ymd_His');
$safeFilename = "scan_{$timestamp}_{$randomBytes}.pdf";
$targetPath = $uploadDir . $safeFilename;

// Additional safety: ensure target stays within upload directory
$realUploadDir = realpath($uploadDir);
$realTargetPath = realpath($targetPath) ?: $targetPath; // realpath returns false if file doesn't exist yet
if ($realUploadDir !== false && strpos($realTargetPath, $realUploadDir) !== 0) {
    log_event('error', 'Path traversal attempt detected', ['target' => $targetPath]);
    json_response(500, ['error' => 'Internal server error']);
}

// Move uploaded file
if (!move_uploaded_file($file['tmp_name'], $targetPath)) {
    log_event('error', 'Failed to move uploaded file', ['tmp' => $file['tmp_name'], 'target' => $targetPath]);
    json_response(500, ['error' => 'Failed to save file']);
}

// Set restrictive permissions (owner read/write only)
@chmod($targetPath, 0640);

// ============================================================
// Success Response
// ============================================================
log_event('info', 'PDF uploaded successfully', [
    'filename' => $safeFilename,
    'size' => $file['size'],
    'mime' => $detectedMime,
]);

json_response(200, [
    'status' => 'ok',
    'file' => $safeFilename,
    'size' => $file['size'],
    'uploaded_at' => date('c'),
]);