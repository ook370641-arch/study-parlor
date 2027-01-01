import { Ie, lerp } from './media-math'
import { StarMap } from './StarMap'

interface Painting { src: string; focus: string; bright?: boolean }

export interface VariantProps {
  p: number
  u: number
  painting: Painting
  time: number
  uid: string
  coreScale?: number
  wordBreath?: number
}

interface Lobe { cx: number; cy: number; dx: number; dy: number; ph: number; t0: number; t1: number; maxR: number; aspect: number }

const LOBES: Lobe[] = [
  { cx: 960, cy: 486, dx: 34, dy: 26, ph: 0.0, t0: 2, t1: 62, maxR: 820, aspect: 0.84 },
  { cx: 750, cy: 415, dx: 42, dy: 30, ph: 1.3, t0: 9, t1: 73, maxR: 720, aspect: 0.76 },
  { cx: 1195, cy: 520, dx: -38, dy: 34, ph: 2.5, t0: 16, t1: 79, maxR: 760, aspect: 0.9 },
  { cx: 520, cy: 625, dx: 44, dy: -32, ph: 3.6, t0: 22, t1: 86, maxR: 780, aspect: 0.72 },
  { cx: 1390, cy: 345, dx: -46, dy: -28, ph: 4.8, t0: 31, t1: 90, maxR: 800, aspect: 0.8 },
  { cx: 1330, cy: 760, dx: -34, dy: -38, ph: 5.9, t0: 38, t1: 95, maxR: 820, aspect: 0.74 },
]

function lobeMask(pProg: number, time: number, lag: number, scaleMul: number): string {
  return LOBES.map(l => {
    const grow = Ie(l.t0 + lag, l.t1, pProg)
    const rx = Math.max(0.1, grow * l.maxR * scaleMul)
    const ry = Math.max(0.1, grow * l.maxR * l.aspect * scaleMul)
    const cx = l.cx + Math.sin(time * 0.34 + l.ph) * l.dx
    const cy = l.cy + Math.cos(time * 0.29 + l.ph) * l.dy
    // 宽羽化 + 多层内过渡，像显影液逐渐冲淡银盐
    return `radial-gradient(${rx.toFixed(1)}px ${ry.toFixed(1)}px at ${cx.toFixed(1)}px ${cy.toFixed(1)}px, rgba(0,0,0,1) 44%, rgba(0,0,0,0.92) 58%, rgba(0,0,0,0.42) 76%, transparent 100%)`
  }).join(', ')
}

type ImgBox = { left: number; top: number; width: number; height: number }
const DEFAULT_IMG_BOX: ImgBox = { left: 0, top: 0, width: 1920, height: 1080 }

export default function InkAMedium({ p, u, painting, time, coreScale = 0, hideStarMap = false, imgBox = DEFAULT_IMG_BOX }: { p: number; u: number; painting: Painting; time: number; coreScale?: number; hideStarMap?: boolean; imgBox?: ImgBox }) {
  const fade = 1 - u

  const halfBlur = lerp(20, 4, Ie(10, 88, p))
  const halfBright = lerp(0.48, 0.85, Ie(8, 90, p))
  const halfSat = lerp(0.3, 0.84, Ie(12, 88, p))
  const halfSepia = lerp(0.44, 0.03, Ie(12, 82, p))

  const sharpBlur = lerp(2.4, 0, Ie(16, 88, p))
  const sharpSat = lerp(0.62, 1, Ie(20, 95, p))
  const sharpBright = lerp(0.78, 1, Ie(20, 95, p))

  const maskHalf = lobeMask(p, time, 0, 1.06)
  const maskSharp = lobeMask(p, time, 12, 0.86)
  const edgeMist = lerp(0.52, 0, Ie(20, 98, p))
  const finalClean = Ie(90, 99, p)

  return (
    <>
      <div className="absolute inset-0 overflow-hidden" style={{ opacity: fade }}>
        {/* 深墨显影池：墨底 + 极朦胧沉底画作 */}
        <div className="absolute inset-0" style={{ background: '#1a1410' }} />
        <img
          src={painting.src}
          alt=""
          className="object-cover"
          style={{
            position: "absolute",
            ...imgBox,
            objectPosition: painting.focus,
            filter: 'blur(34px) saturate(0.36) brightness(0.32) sepia(0.38)',
            transform: 'scale(1.08)',
            opacity: lerp(0.85, 0.18, Ie(30, 94, p)),
          }}
        />
        {/* 墨池表面浓淡起伏的暖墨云（柔焦有机云团，非硬圆） */}
        <div
          className="absolute inset-0"
          style={{
            background: [
              'radial-gradient(ellipse 680px 420px at 28% 36%, rgba(46,26,14,0.55) 0%, transparent 70%)',
              'radial-gradient(ellipse 760px 480px at 74% 62%, rgba(40,23,13,0.58) 0%, transparent 72%)',
              'radial-gradient(ellipse 920px 640px at 50% 48%, rgba(20,13,9,0.44) 0%, transparent 74%)',
            ].join(', '),
            opacity: lerp(1, 0.15, Ie(35, 96, p)),
          }}
        />

        {/* 开场暖琥珀显影液微光：随画作显影退淡，避免 p 极小时偏死黑（与原生 splash 同款） */}
        <div
          className="absolute inset-0"
          style={{
            background: 'radial-gradient(ellipse 1320px 900px at 50% 45%, rgba(110,64,34,0.44) 0%, rgba(70,41,23,0.28) 52%, rgba(40,25,15,0.12) 74%, transparent 88%)',
            opacity: lerp(1, 0, Ie(25, 75, p)),
          }}
        />

        {/* 半显影层：泡在显影液里刚泛出的柔焦轮廓 */}
        <div
          className="absolute inset-0"
          style={{ WebkitMaskImage: maskHalf, maskImage: maskHalf }}
        >
          <img
            src={painting.src}
            alt=""
            className="object-cover"
            style={{
              position: "absolute",
              ...imgBox,
              objectPosition: painting.focus,
              filter: `blur(${halfBlur.toFixed(2)}px) saturate(${halfSat.toFixed(3)}) brightness(${halfBright.toFixed(3)}) sepia(${halfSepia.toFixed(3)})`,
            }}
          />
          {/* 墨池水色滤镜（把半显影区轻轻压回暖褐显影液色温） */}
          <div className="absolute inset-0" style={{ background: `rgba(26,17,11,${lerp(0.2, 0.0, Ie(16, 88, p)).toFixed(3)})` }} />
        </div>

        {/* 精显影层：局部先对焦、再清晰、色彩浮起 */}
        <div
          className="absolute inset-0"
          style={{ WebkitMaskImage: maskSharp, maskImage: maskSharp }}
        >
          <img
            src={painting.src}
            alt=""
            className="object-cover"
            style={{
              position: 'absolute',
              ...imgBox,
              objectPosition: painting.focus,
              filter: `blur(${sharpBlur.toFixed(2)}px) saturate(${sharpSat.toFixed(3)}) brightness(${sharpBright.toFixed(3)})`,
            }}
          />
        </div>

        {/* 外围残余薄墨雾均匀收敛 */}
        <div
          className="absolute inset-0"
          style={{
            background: 'radial-gradient(ellipse 120% 115% at 50% 46%, transparent 32%, rgba(24,16,11,0.72) 76%, rgba(20,14,10,0.92) 100%)',
            opacity: edgeMist,
          }}
        />

        {/* 显影池中心暖琥珀微光（柔散无环） */}
        <div
          className="absolute inset-0"
          style={{
            background: `radial-gradient(circle 760px at 50% 45%, rgba(217,119,87,${(0.08 * (1 - Ie(50, 92, p))).toFixed(3)}) 0%, transparent 70%)`,
          }}
        />

        {/* 终态洁净原画叠合 */}
        {finalClean > 0 && (
          <img
            src={painting.src}
            alt=""
            className="object-cover"
            style={{ position: "absolute", ...imgBox, objectPosition: painting.focus, opacity: finalClean }}
          />
        )}
      </div>

      {!hideStarMap && <StarMap p={p} opacity={fade} bright={painting.bright} uid="a" coreScale={coreScale} />}
    </>
  )
}
