/**
 * host 半共享类型：TwoFactorData 的 zod 持久化记录 schema 与派生类型。
 *
 * 记录 schema 是 domain 的 durable 边界校验器（见 @deepseek-ai/dsh-storage-domain），
 * 也是 service / gate / routes 之间共享的取值类型（z.infer 派生，避免重复声明）。
 *
 * 字段说明（规范 2.5）：
 *  - encryptedSecret：AES-256-GCM 密文（base64，含 KDF 头），绝非明文/ base32；
 *  - enabled：是否已启用 2FA；
 *  - recoveryCodeHashes：恢复码的 bcrypt 哈希列表（顺序与索引一一对应）；
 *  - usedRecoveryCodeIndexes：已消费的恢复码索引；
 *  - enrolledAt：绑定时间戳（epoch 毫秒）。
 */

import { z } from 'zod'

/** 一张登记记录的持久化形状（domain 的 durable 边界校验器）。 */
export const twoFactorRecord = z.object({
  encryptedSecret: z.string().min(1),
  enabled: z.boolean(),
  recoveryCodeHashes: z.array(z.string()),
  usedRecoveryCodeIndexes: z.array(z.number().int().nonnegative()),
  enrolledAt: z.number().int().nonnegative(),
})

/** TwoFactorData 类型（z.infer 派生）。 */
export type TwoFactorData = z.infer<typeof twoFactorRecord>

/** 单登记身份 id（DSH 单操作者，默认 'default'，见决策 D-02）。 */
export const DEFAULT_ENROLLMENT_ID = 'default'
