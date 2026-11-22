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
        navy: {
          DEFAULT: '#162657',
          brand: '#263C83',
          dark: '#0F1B42',
          light: '#EEF2FF',
        },
        orange: {
          brand: '#F47C20',
          hover: '#D9650F',
          light: '#FFF3E8',
        },
        saudi: {
          green: '#162657',
          'green-dark': '#263C83',
          'green-light': '#EEF2FF',
        },
        slate: {
          deep: '#162657',
        },
        surface: {
          pure: '#FFFFFF',
          muted: '#F8FAFC',
        },
        offline: {
          amber: '#F47C20',
          'amber-light': '#FFF3E8',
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
