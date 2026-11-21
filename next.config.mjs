/** @type {import('next').NextConfig} */
const isApkBuild = process.env.BUILD_TARGET === 'apk';

const nextConfig = {
  output: isApkBuild ? 'export' : undefined,
  images: {
    unoptimized: true,
  },
  trailingSlash: isApkBuild,
};

export default nextConfig;
