import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Disco Elysium 暗色仪式感
        ink:    '#2a1f1a',  // 深褐 主背景
        parchment: '#e8d5b7',  // 米色 主文字
        ember:  '#d97757',  // 暖橙 强调 / CTA
        slate:  '#3a5a6a',  // 蓝灰 次要 / 阴影偏移
        wine:   '#8a3a3a',  // 深红 警告 / 关键状态
        wildcard: '#8b7fb8'   // 紫罗兰 意外之径
      },
      fontFamily: {
        // 本机常只装 Source Han Serif SC Heavy 单体字库，Chromium 会把 Source Han Serif SC 400 映射成 Heavy；
        // 优先走可变字重完整的 Noto Serif SC，缺装 Noto 的环境再回退 Source Han Serif SC / Georgia。
        serif: ['"Noto Serif SC"', '"Source Han Serif SC"', 'Georgia', 'serif'],
        sans:  ['"Source Han Sans SC"', '"Microsoft YaHei"', 'system-ui', '-apple-system', 'sans-serif']
      },
      animation: {
        lightSweep: 'lightSweep 0.6s ease-out forwards',
      },
      keyframes: {
        lightSweep: {
          '0%': { transform: 'translateY(-100%)' },
          '100%': { transform: 'translateY(100%)' },
        },
      },
    }
  },
  plugins: []
} satisfies Config
