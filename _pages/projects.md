---
layout: page
title: /projects
seo_title: Research Projects | Superconducting Qubits, SQuADDS, QCap, Scientific ML
seo_description: Research projects by Sadman Ahmed Shanto, covering quasiparticle dynamics in superconducting devices, SQuADDS design automation, the QCap capacitance model, muon telescopes, and traffic simulation.
permalink: /projects/
nav: true
nav_order: 1
display_categories: [grad-research, undergrad-research, classes, fun]
horizontal: false
---

Projects that I have worked on over the years... Includes work done as part of my PhD to command-line tools for renaming WhatsApp images—and *everything* in between.

{% include live-facts.liquid %}

<!-- pages/projects.md -->
<div class="projects">
{% if site.enable_project_categories and page.display_categories %}
  <!-- Display categorized projects -->
  {% for category in page.display_categories %}
  <a id="{{ category }}" href=".#{{ category }}">
    <h2 class="category{% if category == 'grad-research' %} grad-research-header{% endif %}{% if category == 'undergrad-research' %} undergrad-research-header{% endif %}{% if category == 'classes' %} classes-header{% endif %}{% if category == 'fun' %} fun-header{% endif %}">{{ category }}</h2>
  </a>
  {% assign categorized_projects = site.projects | where: "category", category %}
  {% assign sorted_projects = categorized_projects | sort: "importance" %}
  <!-- Generate cards for each project -->
  {% if page.horizontal %}
  <div class="container">
    <div class="row row-cols-1 row-cols-md-2">
    {% for project in sorted_projects %}
      {% include projects_horizontal.liquid %}
    {% endfor %}
    </div>
  </div>
  {% else %}
  <div class="row row-cols-1 row-cols-md-3">
    {% for project in sorted_projects %}
      {% include projects.liquid %}
    {% endfor %}
  </div>
  {% endif %}
  {% endfor %}

{% else %}

<!-- Display projects without categories -->

{% assign sorted_projects = site.projects | sort: "importance" %}

  <!-- Generate cards for each project -->

{% if page.horizontal %}

  <div class="container">
    <div class="row row-cols-1 row-cols-md-2">
    {% for project in sorted_projects %}
      {% include projects_horizontal.liquid %}
    {% endfor %}
    </div>
  </div>
  {% else %}
  <div class="row row-cols-1 row-cols-md-3">
    {% for project in sorted_projects %}
      {% include projects.liquid %}
    {% endfor %}
  </div>
  {% endif %}
{% endif %}
</div>
