import { createRouter, createWebHistory } from 'vue-router'
import HomeView from '../views/HomeView.vue'
import ConsoleView from '../views/ConsoleView.vue'
import LabView from '../views/LabView.vue'

const routes = [
  {
    path: '/',
    name: 'home',
    component: HomeView,
  },
  {
    path: '/console',
    name: 'console',
    component: ConsoleView,
  },
  {
    path: '/lab',
    name: 'lab',
    component: LabView,
  },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
})

export default router