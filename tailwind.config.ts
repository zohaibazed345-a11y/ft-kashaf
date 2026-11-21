import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        saudi: {
          green: '#006C35',
          'green-dark': '#005128',
          'green-light': '#E6F4EC',
        },
        slate: {
          deep: '#0F172A',
        },
        surface: {
          pure: '#FFFFFF',
          muted: '#F8FAFC',
        },
        offline: {
          amber: '#D97706',
          'amber-light': '#FEF3C7',
        },
      },
      minHeight: {
        touch: '56px', // 56dp minimum glove-friendly touch target
      },
      minWidth: {
        touch: '56px',
      },
      spacing: {
        touch: '56px',
      },
    },
  },
  plugins: [],
};

export default config;
