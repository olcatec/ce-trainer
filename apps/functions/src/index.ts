/**
 * お問い合わせ(inquiries)が書かれたら、運営の Google Chat に知らせる。
 * Webhook の URL は Secret Manager の CHAT_WEBHOOK_URL(まなメドの朝の要約と同じスペース)。
 */
export { cleaningrank } from './cleaningCallable.js'
import { defineSecret } from 'firebase-functions/params'
import { onDocumentCreated } from 'firebase-functions/v2/firestore'
import { logger } from 'firebase-functions/v2'
import { inquiryChatText, type InquiryDoc } from './chatMessage.js'

const CHAT_WEBHOOK_URL = defineSecret('CHAT_WEBHOOK_URL')

export const notifyinquiry = onDocumentCreated(
  {
    document: 'inquiries/{inquiryId}',
    region: 'asia-northeast1',
    secrets: [CHAT_WEBHOOK_URL],
    memory: '256MiB',
    timeoutSeconds: 30,
    retry: false
  },
  async event => {
    const doc = (event.data?.data() ?? {}) as InquiryDoc
    const text = inquiryChatText(event.params.inquiryId, process.env.GCLOUD_PROJECT ?? '', doc)
    const response = await fetch(CHAT_WEBHOOK_URL.value(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ text })
    })
    if (!response.ok) {
      logger.error('Google Chat への通知に失敗', {
        status: response.status,
        id: event.params.inquiryId
      })
    }
  }
)
