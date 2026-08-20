/**
 * 恢复码管理（规范 F-04 / F-05）。
 * 纯算法层，无 DSH 运行时依赖（bcryptjs 为纯 JS）。
 *
 * 契约：
 *  - 生成 N 个 L 字符的恢复码，明文只返回一次；
 *  - 仅存 bcrypt 哈希（不变式 I-3）；
 *  - 每个恢复码一次性使用（消费后索引入 usedRecoveryCodeIndexes）；
 *  - 用尽后拒绝。
 */

import bcrypt from 'bcryptjs'
import { randomFillSync } from 'node:crypto'
import { err } from './errors.js'

export interface RecoveryParams {
  /** 恢复码数量，默认 10。 */
  count: number
  /** 恢复码长度（字符），默认 8。 */
  length: number
  /** bcrypt 工作因子。 */
  bcryptRounds?: number
}

export const DEFAULT_RECOVERY_PARAMS: RecoveryParams = {
  count: 10,
  length: 8,
  bcryptRounds: 10,
}

/** RFC 4648 base32 字母表（无易混淆字符，适合人工誊写）。 */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function randomCode(length: number): string {
  const bytes = new Uint8Array(length)
  // 用 crypto 安全随机
  randomFillSync(bytes)
  let s = ''
  for (let i = 0; i < length; i++) {
    s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]
  }
  return s
}

/**
 * 生成一批恢复码与它们的 bcrypt 哈希。
 * 返回 { plain, hashes }，其中 plain 仅此一次出现（调用方负责只在绑定成功时展示一次）。
 */
export async function generateRecoveryCodes(
  params: RecoveryParams,
): Promise<{ plain: string[]; hashes: string[] }> {
  const rounds: number = params.bcryptRounds ?? DEFAULT_RECOVERY_PARAMS.bcryptRounds!
  const plain: string[] = []
  const hashes: string[] = []
  for (let i = 0; i < params.count; i++) {
    const code = randomCode(params.length)
    plain.push(code)
    hashes.push(await bcrypt.hash(code, rounds))
  }
  return { plain, hashes }
}

/**
 * 校验一个恢复码是否命中某个未使用的哈希。
 * 返回命中的索引（-1 表示未命中）。
 * 调用方应传入已排除 usedRecoveryCodeIndexes 的候选哈希 + 其原始索引映射。
 */
export async function matchRecoveryCode(
  code: string,
  candidates: { index: number; hash: string }[],
): Promise<number> {
  for (const { index, hash } of candidates) {
    if (await bcrypt.compare(code, hash)) {
      return index
    }
  }
  return -1
}

/**
 * 高层消费语义：验证一次性恢复码。
 * @param code 用户提交的恢复码
 * @param hashes 全部恢复码哈希（顺序与索引对应）
 * @param usedIndexes 已使用索引
 * @returns 命中且未使用的索引；若不匹配或已使用则抛 2FA_INVALID_RECOVERY
 */
export async function consumeRecoveryCode(
  code: string,
  hashes: string[],
  usedIndexes: number[],
): Promise<number> {
  const used = new Set(usedIndexes)
  const candidates = hashes
    .map((hash, index) => ({ index, hash }))
    .filter(({ index }) => !used.has(index))
  const hit = await matchRecoveryCode(code, candidates)
  if (hit === -1) {
    throw err('2FA_INVALID_RECOVERY')
  }
  return hit
}
