# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Company website for zrdeng.com (ZRD Engineering Group). One static page: `index.html` + `style.css` + `img/`. No framework, no build step; preview by opening `index.html` in a browser.

- `_old_site/`: raw material saved from the previous GoDaddy Website Builder site (text in `index_godaddy.html`, full-size source photos). Not deployed.
- `img/`: web-sized copies of the photos (JPEG q80, max 1200 px wide; the hero image is 2000 px max). Resize new photos the same way before adding them.
- Contact uses only mailto:/tel: links, with no form service.

## Hosting / DNS
- Registrar and DNS: Porkbun. Hosting: GitHub Pages, repo `ZRDENGINEERING/zrdeng-web`, served from `main` /. The `CNAME` file must stay at the repo root. A records point to GitHub (185.199.108–111.153); `www` is a CNAME to `zrdengineering.github.io`.
- Email is Microsoft 365, now managed directly by Microsoft (no longer through GoDaddy); the tenant name NETORGFT10784680 remains from the GoDaddy days. Any DNS change must keep the MX, SPF, autodiscover, DKIM selector1/2, msoid, lync/sip and DMARC records intact.
