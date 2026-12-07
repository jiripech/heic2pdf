import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'DocScan HEIC to PDF',
  description: 'Crop HEIC invoices and thermal receipts into multi-page PDFs offline.',
  manifest: '/manifest.webmanifest'
};

export const viewport: Viewport = {
  themeColor: '#1e293b'
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
