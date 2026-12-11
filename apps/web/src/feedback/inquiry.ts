/** お問い合わせを Firestore の inquiries に書く(読むのは運営だけ。書いたら Google Chat に知らせる) */
import { addDoc, collection, serverTimestamp } from 'firebase/firestore/lite'
import { getDb } from '@/firebase/client'
import pkg from '../../package.json'
import type { InquiryInput } from './validate'

export async function submitInquiry(input: InquiryInput): Promise<void> {
  const db = await getDb()
  await addDoc(collection(db, 'inquiries'), {
    category: input.category,
    name: input.name.trim(),
    email: input.email.trim(),
    message: input.message.trim(),
    page: input.page,
    appVersion: pkg.version,
    createdAt: serverTimestamp()
  })
}
