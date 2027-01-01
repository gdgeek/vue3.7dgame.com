<template>
  <section class="studio-start" aria-label="创作入口">
    <div class="studio-projects">
      <router-link to="/verse/index" class="studio-project">
        <span
          ><strong>我的场景</strong
          ><small>搭建空间，预览和发布作品</small></span
        >
        <svg viewBox="0 0 116 92" aria-hidden="true">
          <g
            fill="none"
            stroke="currentColor"
            stroke-linejoin="round"
            stroke-linecap="round"
            stroke-width="1.4"
          >
            <path
              d="m6 55 52 28 52-28M6 47l52-28 52 28-52 28Z"
              stroke="#aacdc3"
            />
            <path d="m17 46 41-22 41 22-41 22Z" fill="#e0f3ec" />
            <path d="M17 46v5l41 22 41-22v-5M58 68v5" />
            <path d="M30 47V28l16-9 16 9v19l-16 9Z" fill="white" />
            <path d="m30 28 16 9 16-9m-16 9v19" />
            <path d="M54 41V19L72 9l18 10v22L72 51Z" fill="#fff" />
            <path d="m54 19 18 10 18-10v22L72 51V29" fill="#b1e5d5" />
            <path d="M67 52v-8m-7-1 7-15 7 15-7 4Z" fill="#61bf9f" />
            <path d="M40 61v-6m-6-1 6-12 6 12-6 3Z" fill="#95d7bf" />
          </g>
        </svg>
      </router-link>
      <router-link to="/meta/list" class="studio-project">
        <span
          ><strong>我的实体</strong><small>组合素材，编写交互脚本</small></span
        >
        <svg viewBox="0 0 116 92" aria-hidden="true">
          <g
            fill="none"
            stroke="currentColor"
            stroke-linejoin="round"
            stroke-linecap="round"
            stroke-width="1.4"
          >
            <path
              d="M58 5 18 26v41l40 21 40-21V26Z"
              stroke="#9cbdde"
              stroke-dasharray="3 4"
            />
            <path
              d="m18 26 40 21 40-21M58 47v41"
              stroke="#9cbdde"
              stroke-dasharray="3 4"
            />
            <path d="m27 52 31-16 31 16v9L58 77 27 61Z" fill="white" />
            <path d="m27 52 31 16 31-16v9L58 77v-9" fill="#d7e8fc" />
            <path d="M34 40V23l24-13 24 13v17L58 53Z" fill="white" />
            <path d="m34 23 24-13 24 13-24 13Z" fill="#dcecff" />
            <path d="M58 36v17l24-13V23Z" fill="#90bdf1" />
            <path d="m46 17 24 13v16M46 30l24-13" />
            <rect x="15.5" y="23.5" width="5" height="5" fill="white" />
            <rect x="95.5" y="23.5" width="5" height="5" fill="white" />
            <rect x="55.5" y="84" width="5" height="5" fill="white" />
          </g>
        </svg>
      </router-link>
    </div>

    <h2>素材库</h2>
    <nav class="studio-assets" aria-label="素材库">
      <router-link
        v-for="asset in assets"
        :key="asset.type"
        :to="`/resource/${asset.type}/index`"
      >
        <el-icon><component :is="asset.icon"></component></el-icon>
        {{ asset.title }}
        <el-icon><ArrowRight></ArrowRight></el-icon>
      </router-link>
    </nav>

    <h2>创作指南</h2>
    <details v-for="item in help" :key="item.title">
      <summary>
        <el-icon><ArrowRight></ArrowRight></el-icon>{{ item.title }}
      </summary>
      <p>{{ item.text }}</p>
    </details>
    <details
      @toggle="showOverview = ($event.target as HTMLDetailsElement).open"
    >
      <summary>
        <el-icon><ArrowRight></ArrowRight></el-icon>了解 XRUGC 平台
      </summary>
      <PlatformOverview v-if="showOverview"></PlatformOverview>
    </details>
  </section>
</template>

<script setup lang="ts">
import { ref } from "vue";
import {
  ArrowRight,
  Box,
  Picture,
  Headset,
  VideoCamera,
} from "@element-plus/icons-vue";
import PlatformOverview from "./PlatformOverview.vue";

const showOverview = ref(false);
const assets = [
  { type: "polygen", title: "模型", icon: Box },
  { type: "picture", title: "图片", icon: Picture },
  { type: "audio", title: "音频", icon: Headset },
  { type: "video", title: "视频", icon: VideoCamera },
];
const help = [
  {
    title: "怎样把素材放进场景？",
    text: "先在素材库上传模型、图片、音频或视频，再到「我的实体」把素材组合成实体。打开「我的场景」，添加实体后就能调整位置和大小。",
  },
  {
    title: "交互脚本写在哪里？",
    text: "需要在多个场景中复用的动作，写在实体编辑器里。只对当前场景生效的交互，写在场景编辑器里。",
  },
  {
    title: "怎样预览和发布作品？",
    text: "从「我的场景」打开作品，进入场景编辑器。保存并预览效果，确认无误后在编辑器中发布。",
  },
];
</script>
