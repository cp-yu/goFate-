/** 请求违反游戏规则（HTTP 层映射为 4xx）：人生状态不变。 */
export class RejectError extends Error {
  readonly status: number
  constructor(message: string, status = 400) {
    super(message)
    this.name = 'RejectError'
    this.status = status
  }
}
