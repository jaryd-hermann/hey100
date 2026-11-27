import path from 'path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  trailingSlash: false,
  outputFileTracingRoot: path.join(__dirname),
  outputFileTracingIncludes: { '/a/[id]/image': ['./assets/fonts/**'] },
  images: { remotePatterns: [{ protocol: 'https', hostname: '**.supabase.co' }] },
};

export default nextConfig;
