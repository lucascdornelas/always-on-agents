# Mini Design System — Onfly (Tailwind CSS)

Este documento define os tokens de fundação e padrões visuais básicos inspirados na identidade da **Onfly**, para manter consistência visual em aplicações web construídas com Tailwind CSS.

---

## 1. Logo e Marca

- **Referências oficiais (SVG / PNG transparente):**
  - Brandfetch Global: `https://brandfetch.com/onfly.com`
  - Brandfetch MX (paleta de UI): `https://brandfetch.com/onfly.mx`
- **Aplicação:**
  - Logo **branco** sobre fundo `brand-500` (`#009EFB`) ou `ink-900` (`#192A3D`).
  - Logo **azul/escuro** sobre fundo branco (`#FFFFFF`) ou `surface-canvas` (`#F5F7FA`).

---

## 2. Fundação Visual

### Cores Principais (Confirmadas da Marca)
- **Azul Primário (Brand / Azure):** `#009EFB` — CTAs principais, links ativos, foco e destaques.
- **Azul Escuro (Charcoal Navy):** `#192A3D` — Títulos, texto principal, sidebars escuras e alto contraste.
- **Fundo de Superfície (Canvas):** `#F5F7FA` — Fundo geral da aplicação atrás de cards brancos.
- **Acento Verde (Highlight):** `#B1F599` — Uso pontual em badges ou destaques sobre fundos escuros.

### Tipografia
- **Display / Títulos:** `Poppins` (`500`, `600`, `700`)
- **Corpo / UI:** `Rubik` (`400`, `500`, `600`)

```html
<!-- Importação via Google Fonts -->
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link
  href="https://fonts.googleapis.com/css2?family=Poppins:wght@500;600;700&family=Rubik:wght@400;500;600&display=swap"
  rel="stylesheet"
/>
```

---

## 3. Configuração dos Tokens no Tailwind CSS

### Opção A: Tailwind CSS v4 (`src/index.css` ou `globals.css`)

```css
@import "tailwindcss";

@theme {
  /* === TIPOGRAFIA === */
  --font-display: "Poppins", ui-sans-serif, system-ui, sans-serif;
  --font-sans: "Rubik", ui-sans-serif, system-ui, sans-serif;

  /* === BRAND (ancorado no #009EFB) === */
  --color-brand-50:  #EBF8FF;
  --color-brand-100: #D1EFFF;
  --color-brand-200: #A3DFFF;
  --color-brand-300: #66C8FF;
  --color-brand-400: #29B2FD;
  --color-brand-500: #009EFB; /* Oficial */
  --color-brand-600: #0082D1; /* Hover principal */
  --color-brand-700: #0066A6; /* Active / pressed */
  --color-brand-800: #004D7D;
  --color-brand-900: #003557;

  /* === SUPERFÍCIES E NEUTROS (ancorado no #F5F7FA e #192A3D) === */
  --color-surface-canvas:  #F5F7FA; /* Fundo geral da aplicação (Oficial) */
  --color-surface-card:    #FFFFFF; /* Cards, modais, inputs */
  --color-surface-subtle:  #EDF1F7; /* Hover em linhas/tabelas */

  --color-ink-900: #192A3D; /* Texto principal / Títulos (Oficial) */
  --color-ink-700: #33485F; /* Texto secundário forte */
  --color-ink-500: #5C7085; /* Labels, legendas, placeholders */
  --color-ink-300: #9FB0C2; /* Ícones inativos / disabled */
  --color-ink-200: #D6DFE8; /* Bordas padrão (inputs, dividers) */
  --color-ink-100: #E6ECF2; /* Bordas sutis de cards */

  /* === ACENTO DE MARCA === */
  --color-accent-lime: #B1F599; /* Oficial (uso pontual em badges/dark) */

  /* === SEMÂNTICOS (intenções de UI) === */
  --color-info-bg:      #EBF8FF;
  --color-info-text:    #0066A6;

  --color-success-bg:   #ECFDF3;
  --color-success-text: #15803D;

  --color-warning-bg:   #FFFBEB;
  --color-warning-text: #B45309;

  --color-danger-bg:    #FEF2F2;
  --color-danger-text:  #B91C1C;

  /* === RAIOS DE BORDA === */
  --radius-sm:   0.375rem; /* 6px - chips, badges */
  --radius-md:   0.5rem;   /* 8px - botões, inputs */
  --radius-lg:   0.75rem;  /* 12px - cards */
  --radius-xl:   1rem;     /* 16px - modais, painéis */

  /* === SOMBRAS SUTIS === */
  --shadow-card: 0 1px 3px 0 rgb(25 42 61 / 0.06), 0 1px 2px -1px rgb(25 42 61 / 0.04);
  --shadow-popover: 0 10px 25px -5px rgb(25 42 61 / 0.10), 0 4px 10px -6px rgb(25 42 61 / 0.06);
}
```

### Opção B: Tailwind CSS v3 (`tailwind.config.ts`)

```ts
import type { Config } from "tailwindcss";

export default {
  theme: {
    extend: {
      fontFamily: {
        display: ["Poppins", "ui-sans-serif", "system-ui", "sans-serif"],
        sans: ["Rubik", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      colors: {
        brand: {
          50: "#EBF8FF",
          100: "#D1EFFF",
          200: "#A3DFFF",
          300: "#66C8FF",
          400: "#29B2FD",
          500: "#009EFB",
          600: "#0082D1",
          700: "#0066A6",
          800: "#004D7D",
          900: "#003557",
        },
        surface: {
          canvas: "#F5F7FA",
          card: "#FFFFFF",
          subtle: "#EDF1F7",
        },
        ink: {
          100: "#E6ECF2",
          200: "#D6DFE8",
          300: "#9FB0C2",
          500: "#5C7085",
          700: "#33485F",
          900: "#192A3D",
        },
        accent: {
          lime: "#B1F599",
        },
        info: {
          bg: "#EBF8FF",
          text: "#0066A6",
        },
        success: {
          bg: "#ECFDF3",
          text: "#15803D",
        },
        warning: {
          bg: "#FFFBEB",
          text: "#B45309",
        },
        danger: {
          bg: "#FEF2F2",
          text: "#B91C1C",
        },
      },
      boxShadow: {
        card: "0 1px 3px 0 rgb(25 42 61 / 0.06), 0 1px 2px -1px rgb(25 42 61 / 0.04)",
        popover: "0 10px 25px -5px rgb(25 42 61 / 0.10), 0 4px 10px -6px rgb(25 42 61 / 0.06)",
      },
    },
  },
} satisfies Config;
```

---

## 4. Receitas de Componentes Base

- **Body / Layout base:**
  `bg-surface-canvas text-ink-900 font-sans antialiased`
- **Títulos:**
  `font-display font-semibold text-ink-900 tracking-tight`
- **Cards / Containers:**
  `bg-surface-card border border-ink-100 rounded-lg shadow-card p-6`
- **Botão Primário:**
  `bg-brand-500 hover:bg-brand-600 active:bg-brand-700 text-white font-medium rounded-md px-4 py-2 transition-colors`
- **Botão Secundário / Outline:**
  `bg-white hover:bg-surface-subtle text-ink-900 border border-ink-200 font-medium rounded-md px-4 py-2 transition-colors`
- **Input:**
  `bg-white border border-ink-200 rounded-md px-3 py-2 text-ink-900 placeholder:text-ink-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500`
- **Badges de Status:**
  - Info: `bg-info-bg text-info-text text-xs font-medium px-2.5 py-0.5 rounded-sm`
  - Sucesso: `bg-success-bg text-success-text text-xs font-medium px-2.5 py-0.5 rounded-sm`
  - Alerta: `bg-warning-bg text-warning-text text-xs font-medium px-2.5 py-0.5 rounded-sm`
  - Erro: `bg-danger-bg text-danger-text text-xs font-medium px-2.5 py-0.5 rounded-sm`