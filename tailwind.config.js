/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        forest: {
          DEFAULT: '#174D38',
          50: '#EEF5F1',
          100: '#D5E7DD',
          200: '#ACCFC0',
          600: '#174D38',
          700: '#123D2C',
          800: '#0D2E21',
        },
        gold: {
          DEFAULT: '#D5A34D',
          50: '#FBF6EB',
          100: '#F5E9CE',
          200: '#EAD29D',
          500: '#D5A34D',
          600: '#B88735',
        },
        ivory: {
          DEFAULT: '#F8F3E9',
          50: '#FCFBF7',
          100: '#F8F3E9',
          200: '#EFE6D5',
        },
        terracotta: {
          DEFAULT: '#6E382B',
          50: '#F6ECE9',
          600: '#6E382B',
          700: '#582B21',
        },
        ink: {
          DEFAULT: '#292D29',
          muted: '#777777',
        },
        status: {
          success: '#31845A',
          error: '#C74C4C',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        serif: ['Georgia', 'Cambria', 'Times New Roman', 'serif'],
      },
      boxShadow: {
        card: '0 1px 3px 0 rgba(23, 77, 56, 0.06), 0 1px 2px -1px rgba(23, 77, 56, 0.04)',
        elevated: '0 10px 25px -5px rgba(23, 77, 56, 0.08), 0 4px 10px -2px rgba(23, 77, 56, 0.04)',
      },
    },
  },
  plugins: [],
};
