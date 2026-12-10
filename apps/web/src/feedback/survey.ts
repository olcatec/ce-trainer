/** 練習の終わりのアンケートを Firestore の surveys に書く(匿名。読むのは運営だけ) */
import { addDoc, collection, serverTimestamp } from 'firebase/firestore/lite'
import { getDb } from '@/firebase/client'
import pkg from '../../package.json'
import type { SurveyAnswers, SurveyContext } from './validate'

export async function submitSurvey(answers: SurveyAnswers, context: SurveyContext): Promise<void> {
  const db = await getDb()
  await addDoc(collection(db, 'surveys'), {
    ...answers,
    comment: answers.comment.trim(),
    ...context,
    appVersion: pkg.version,
    createdAt: serverTimestamp()
  })
}
