import { createMDX } from 'fumadocs-mdx/next';

const withMDX = createMDX();

/** @type {import('next').NextConfig} */
const config = {
  reactStrictMode: true,
  transpilePackages: ['fumadocs-ui', 'fumadocs-core', '@fumadocs/ui'],
  async redirects() {
    // The coursework pages live on the site that serves the live blocks.
    return [
      { source: '/hw', destination: 'https://localmode.ai/hw', permanent: false },
      { source: '/hw/:slug', destination: 'https://localmode.ai/hw/:slug', permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ];
  },
};

export default withMDX(config);
