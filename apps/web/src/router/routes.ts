import type { RouteRecordRaw } from 'vue-router'

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    component: () => import('@/layouts/MainLayout.vue'),
    children: [
      { path: '', component: () => import('@/pages/HomePage.vue') },
      { path: 'pacemaker', component: () => import('@/pages/pacemaker/PacemakerPage.vue') },
      {
        path: 'pacemaker/:scenarioId',
        component: () => import('@/pages/pacemaker/PacemakerPlayPage.vue'),
        props: true
      },
      { path: 'about', component: () => import('@/pages/AboutPage.vue') },
      { path: ':catchAll(.*)*', component: () => import('@/pages/NotFoundPage.vue') }
    ]
  }
]

export default routes
