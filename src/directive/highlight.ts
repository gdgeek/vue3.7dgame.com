import type { ObjectDirective } from "vue";
import hljs from "highlight.js/lib/core";
import lua from "highlight.js/lib/languages/lua";
import javascript from "highlight.js/lib/languages/javascript";
import "highlight.js/styles/github.css";

hljs.registerLanguage("lua", lua);
hljs.registerLanguage("javascript", javascript);

const previous = new WeakMap<HTMLElement, { code: string; language: string }>();

function renderCode(el: HTMLElement) {
  for (const block of Array.from(
    el.querySelectorAll<HTMLElement>("pre code")
  )) {
    const code = block.textContent || "";
    const language = block.classList.contains("lua") ? "lua" : "javascript";
    const last = previous.get(block);
    if (
      last &&
      last.code === code &&
      last.language === language &&
      block.dataset.highlighted
    ) {
      continue;
    }

    // Vue 只更新文本，highlight.js 留下的属性会阻止下一次高亮。
    block.textContent = code;
    delete block.dataset.highlighted;
    block.classList.remove("language-javascript", "language-lua");
    block.classList.add("language-" + language);
    hljs.highlightElement(block);
    previous.set(block, { code, language });
  }
}

const highlightDirective: ObjectDirective<HTMLElement> = {
  beforeMount: renderCode,
  updated: renderCode,
};
export default highlightDirective;
