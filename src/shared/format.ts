// 服务端（总结）与网页共用的文字格式。
import { PUSH_LEVELS, type PushRecord } from './types.ts'

/**
 * 推一把记录：当年见分晓“18 岁 去考清华（38%）✗”；多年目标见分晓“12～18 岁 考清华（30%）✓”、
 * 过期“12～15 岁 考清华（放弃）”、人生结束时仍在进行“12 岁起 考清华（未见分晓）”。
 */
export function pushLine(push: PushRecord): string {
  const percent = `${Math.round((push.p ?? 0) * 100)}%`
  const mark = push.success ? '✓' : '✗'
  if (push.kind === 'now') return `${push.age} 岁 ${push.text}（${percent}）${mark}`
  if (push.status === 'done') return `${push.age}～${push.endAge} 岁 ${push.text}（${percent}）${mark}`
  if (push.status === 'abandoned') return `${push.age}～${push.endAge} 岁 ${push.text}（放弃）`
  return `${push.age} 岁起 ${push.text}（未见分晓）`
}

/** 展示用的成功把握：“很难：像她这样的人大多会失败，只有少数能做到（成功率 30%）”。 */
export function levelText(push: PushRecord, pronoun: '他' | '她'): string {
  const level = PUSH_LEVELS[push.level ?? 0]
  return `${level?.label}：${level?.phrase.replace('{他}', pronoun)}（成功率 ${Math.round((push.p ?? 0) * 100)}%）`
}
