/**
 * 条件 Tailwind PostCSS 插件（供 electron.vite.config.ts inline css.postcss.plugins 与 postcss.config.cjs 共用）：
 * - 对包含 @tailwind / @apply 的 CSS（如 src/styles/globals.css）：完整运行 Tailwind CSS 3 + Autoprefixer，
 *   并原样透传 dependency / dir-dependency messages，Tailwind HMR 语义与直接配置完全一致；
 * - 对不含 @tailwind / @apply 的纯 CSS（如 index.html 内联首屏呼吸球 <style>）：跳过 Tailwind 冷上下文初始化
 *   （实测 Tailwind 对无 @tailwind 指令的 3KB CSS 冷启动也要 ~0.7–2s 主线程 CPU），只跑 Autoprefixer，
 *   让 HTML 首包与 72px 呼吸球在窗口 show 后 ~100–200ms 即画出。
 */
const path = require('node:path')

function createCssPostcssPlugin() {
  return {
    postcssPlugin: 'study-parlor-conditional-tailwind',
    async Once(root, { result }) {
      let needsTailwind = false
      root.walkAtRules((rule) => {
        if (rule.name === 'tailwind' || rule.name === 'apply') {
          needsTailwind = true
          return false
        }
      })
      const postcss = require('postcss')
      const autoprefixer = require('autoprefixer')
      const plugins = needsTailwind
        ? [require('tailwindcss')({ config: path.resolve(__dirname, '..', 'tailwind.config.ts') }), autoprefixer()]
        : [autoprefixer()]
      const processed = await postcss(plugins).process(root.toString(), {
        from: result.opts && result.opts.from,
        map: false,
      })
      root.removeAll()
      root.append(...processed.root.nodes.map(n => n.clone()))
      if (result.messages && processed.messages) {
        for (const m of processed.messages) result.messages.push(m)
      }
    },
  }
}

module.exports = { createCssPostcssPlugin }
