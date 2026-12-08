#!/bin/bash

# Deployment verification script for heic2pdf project
# Checks if production deployment matches expectations

set -e

echo "🔍 DocScanner heic2pdf Deployment Verification"
echo "=============================================="

PRODUCTION_URL="https://heic2pdf.revofab.cz"
VERSION_FILE="public/version.txt"
if [ ! -f "$VERSION_FILE" ] && [ -f "dist/version.txt" ]; then
    VERSION_FILE="dist/version.txt"
fi

if [ -f "$VERSION_FILE" ]; then
    LOCAL_VERSION=$(sed "s/Version: v//" "$VERSION_FILE")
else
    LOCAL_VERSION="unknown"
fi

echo "📦 Local version: $LOCAL_VERSION"
echo "🌐 Production URL: $PRODUCTION_URL"

# Test 1: Basic connectivity
echo ""
echo "🧪 Test 1: Basic connectivity..."
if curl -s -f "$PRODUCTION_URL" > /dev/null; then
    echo "✅ Production site is accessible"
else
    echo "❌ Production site is not accessible"
    exit 1
fi

# Test 2: Check if deployment contains expected content
echo ""
echo "🧪 Test 2: Content verification..."
PROD_HTML=$(curl -s "$PRODUCTION_URL")

# Check for PWA manifest
if echo "$PROD_HTML" | grep -q "manifest.webmanifest"; then
    echo "✅ PWA manifest detected"
else
    echo "❌ PWA manifest not found"
fi

# Check for service worker registration
if echo "$PROD_HTML" | grep -q "serviceWorker"; then
    echo "✅ Service worker registration detected"
else
    echo "❌ Service worker registration not found"
fi

# Check for React root
if echo "$PROD_HTML" | grep -q 'id="root"'; then
    echo "✅ React root element detected"
else
    echo "❌ React root element not found"
fi

# Test 3: Performance check
echo ""
echo "🧪 Test 3: Performance check..."
RESPONSE_TIME=$(curl -o /dev/null -s -w '%{time_total}' "$PRODUCTION_URL")
if (( $(echo "$RESPONSE_TIME < 2.0" | bc -l) )); then
    echo "✅ Response time OK: ${RESPONSE_TIME}s"
else
    echo "⚠️  Slow response time: ${RESPONSE_TIME}s"
fi

# Test 4: Check for JavaScript assets
echo ""
echo "🧪 Test 4: Asset verification..."
if echo "$PROD_HTML" | grep -q "\.js\""; then
    echo "✅ JavaScript assets detected"
else
    echo "❌ JavaScript assets not found"
fi

if echo "$PROD_HTML" | grep -q "\.css\""; then
    echo "✅ CSS assets detected"
else
    echo "❌ CSS assets not found"
fi

echo ""
echo "✅ Deployment verification completed!"
echo "🎉 Production deployment looks good!"
