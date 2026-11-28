---
layout: page
title: Quantum Wells and Resonant Tunneling
description: Solid State Course @ USC
img: assets/img/projects/qwell.svg
img_dark: assets/img/projects/qwell-dark.svg
importance: 5
category: classes
giscus_comments: true
---

**Fall 2022**

<style>
  .qw-notebook { display: block; width: 100%; height: 80vh; border: 0; background: var(--global-bg-color); }
</style>

<iframe id="qw-notebook" class="qw-notebook" src="{{ '/projects/6_project/notebook/' | relative_url }}" title="Interactive notebook on quantum wells and resonant tunneling"></iframe>

<script>
  (() => {
    const frame = document.getElementById("qw-notebook");
    const sync = () => {
      const doc = frame.contentDocument;
      if (!doc || !doc.body) return;
      const dark = document.documentElement.getAttribute("data-theme") === "dark";
      doc.body.classList.toggle("dark", dark);
      doc.body.classList.toggle("dark-theme", dark);
      const accent = dark
        ? "--primary: #ffc72c; --primary-foreground: #1c1c1d; --accent: #4a3f1c;"
        : "--primary: #990000; --primary-foreground: #ffffff; --color-blue-500: #990000; --color-blue-300: #e7b3b3;";
      doc.querySelectorAll("*").forEach((el) => {
        if (!el.shadowRoot) return;
        let style = el.shadowRoot.getElementById("qw-accent");
        if (!style) {
          style = doc.createElement("style");
          style.id = "qw-accent";
          el.shadowRoot.appendChild(style);
        }
        const css = `:host, :host * { ${accent} }`;
        if (style.textContent !== css) style.textContent = css;
      });
      const app = doc.getElementById("App");
      if (!app) return;
      const height = [...app.children].reduce((sum, el) => sum + el.offsetHeight, 0);
      if (height > 200 && Math.abs(frame.offsetHeight - height) > 4) frame.style.height = `${height}px`;
    };
    frame.addEventListener("load", () => setInterval(sync, 400));
  })();
</script>
