/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)"],
      },
      colors: {
        // Brand Colors - Primary Color System
        'brand': {
          'primary': 'var(--color-brand-primary)',
          'dark': 'var(--color-brand-dark)',
          'black': 'var(--color-text-primary)',
          'danger': 'var(--color-brand-danger)',
          'warning': 'var(--color-brand-warning)',
          'success': 'var(--color-brand-success)',
          'surface': 'var(--color-card-bg)',
        },
        // Status Colors
        'status': {
          'success': 'var(--color-status-success)',
          'info': 'var(--color-status-info)',
          'secondary': 'var(--color-status-secondary)',
          'warning': 'var(--color-status-warning)',
          'caution': 'var(--color-status-caution)',
          'error': 'var(--color-status-error)',
          'pending': 'var(--color-status-pending)',
          'special': 'var(--color-status-special)',
          'neutral': 'var(--color-status-neutral)',
        },
        // Semantic Colors
        'semantic': {
          'error': 'var(--color-brand-danger)',
          'alert': 'var(--color-brand-warning)',
          'success': 'var(--color-brand-success)',
          'info': 'var(--color-brand-primary)',
        },
        // Surface Palette
        'surface': {
          'light': {
            'bg': 'var(--color-page-bg)',
            'card': 'var(--color-card-bg)',
            'border': 'var(--color-border)',
            'input-bg': 'var(--color-input-bg)',
            'input-border': 'var(--color-input-border)',
            'divider': 'var(--color-divider)',
          },
        },
      },
      backgroundColor: {
        'page': 'var(--color-page-bg)',
        'card': 'var(--color-card-bg)',
      },
      textColor: {
        'primary': 'var(--color-text-primary)',
        'secondary': 'var(--color-text-secondary)',
      },
      borderColor: {
        'default': 'var(--color-border)',
      },
      borderRadius: {
        'sm': '4px',
        'pill': '6px',
        'md': '8px',
        'lg': '10px',
        'xl': '12px',
        '2xl': '14px',
        '3xl': '16px',
        'full': '9999px',
      },
      boxShadow: {
        'card': '0 0 0 1px var(--color-surface-light-border)',
        'pop': '0 8px 24px rgb(15 23 42 / 0.12)',
        'bar': '0 8px 24px rgb(15 23 42 / 0.12)',
        'dialog': '0 12px 32px rgb(15 23 42 / 0.16)',
      },
      outline: {
        'navy': '2px solid var(--color-focus-ring)',
      },
      transitionDuration: {
        '300': '300ms',
      },
      fontSize: {
        'display': ['32px', { lineHeight: '1.15' }],
        'headline': ['36px', { lineHeight: '1' }],
        'title': ['24px', { lineHeight: '1.2' }],
        'stat': ['30px', { lineHeight: '1' }],
        'heading': ['16px', { lineHeight: '1.3' }],
        'subheading': ['16px', { lineHeight: '1.3' }],
        'group': ['16px', { lineHeight: '1.4' }],
        'body': ['14px', { lineHeight: '1.5' }],
        'small': ['13px', { lineHeight: '1.4' }],
        'caption': ['13px', { lineHeight: '1.4' }],
        'label': ['13px', { lineHeight: '1.4' }],
        'base-input': ['16px', { lineHeight: '1.5' }],
      },
    },
  },
  plugins: [
    function ({ addUtilities, theme }) {
      const colors = theme('colors');
      
      // Focus ring utilities
      addUtilities({
        '.focus-ring': {
          '@apply outline-2 outline-offset-2 outline-[var(--color-focus-ring)]': {},
        },
        '.focus-ring-inset': {
          '@apply outline-2 outline-offset-0 outline-[var(--color-focus-ring)]': {},
        },
        '.transition-theme': {
          '@apply transition-colors duration-300': {},
        },
      });
    },
  ],
}
