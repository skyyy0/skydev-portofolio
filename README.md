<div align="center">

<img src="https://res.cloudinary.com/dnxjhd4ii/image/upload/v1791629123/1783606840288_2_yt5d35.jpg" alt="SkyDev Banner" width="100%" style="border-radius: 16px; max-height: 360px; object-fit: cover;" />

# SKY — Independent Developer Portfolio

**Full-Stack Web • Android (Kotlin) • REST APIs • AI Utilities**

[![Live Site](https://img.shields.io/badge/Live-skydev.cyou-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://skydev.cyou)
[![GitHub](https://img.shields.io/badge/GitHub-skyyy0-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/skyyy0)
[![Telegram](https://img.shields.io/badge/Telegram-@sekaynotdev-26A5E4?style=for-the-badge&logo=telegram&logoColor=white)](https://t.me/sekaynotdev)
[![Email](https://img.shields.io/badge/Email-hello%40skaydev.qqc.me-EA4335?style=for-the-badge&logo=gmail&logoColor=white)](mailto:hello@skaydev.qqc.me)

</div>

---

## ✨ Overview

Portofolio resmi **Sky (SkyDev)** — seorang developer independen otodidak dari Indonesia yang membangun aplikasi web end-to-end, aplikasi Android native, REST API, dan utilitas berbasis AI.

Situs ini dioptimalkan penuh untuk **SEO & AI Search Indexing** (JSON-LD Schema `ProfilePage` / `Person` / `ItemList`, `llms.txt`, `sitemap.xml`, `robots.txt`) serta dilengkapi **Sky AI** — asisten chat & coding langsung dari browser.

---

## 🚀 Featured Projects

| Project | Kategori | Deskripsi | Link |
| :--- | :--- | :--- | :--- |
| **KlipClean** *(Pinned)* | Utility / API | Pengunduh video & MP3 dari **18+ platform** dengan REST API publik | [klipclean.skydev.my.id](https://klipclean.skydev.my.id/) |
| **FieldCast** *(New)* | Streaming | Web nonton live bola & siaran **All TV** langsung dari browser | [fieldcast.skydev.cyou](https://fieldcast.skydev.cyou/) |
| **Audixify** | Music PWA | Streaming musik web gratis tanpa iklan (penerus Noxa) | [audixify.skydev.my.id](https://audixify.skydev.my.id/) |
| **Sky AI** | AI Assistant | Chat & coding mode dengan multi-model & rate limit per model | [skydev.cyou/chat.html](https://skydev.cyou/chat.html) |
| **Noxa (Android)** | Mobile App | Aplikasi streaming musik Android (Kotlin & Jetpack Compose) | [Appteka](https://appteka.store/app/82er337347) |
| **KABAR.ID** | News Portal | Portal agregasi berita Indonesia berbasis Python | [kabarid.up.railway.app](https://kabarid.up.railway.app) |

---

## 🤖 Sky AI — Multi-Model & Rate Limiting

Endpoint serverless Vercel (`/api/chat.js`) terhubung ke provider OpenAI-compatible **`https://bansos.gratis/v1`** dengan proteksi rate limit **per model & per IP**:

| Model ID | Status | Rate Limit (per IP / 10 mnt) |
| :--- | :--- | :--- |
| `deepseek-v4.1-flash-1017` | **Default** | 25 request |
| `minimax-m4` | Optional | 15 request |
| `claude-opus-5.5` | Optional | 6 request |
| `gemini-4-carbon` | Strict Limit | 3 request |

### Environment Variables (Vercel)
```env
BANSOS_API_KEY=your_api_key_here
BANSOS_BASE_URL=https://bansos.gratis/v1
```
*(Fallback otomatis ke `FREEMODEL_API_KEY` jika masih menggunakan env lama).*

---

## 🏆 Hackathon Certificates

- [Certificate #1](https://res.cloudinary.com/dnxjhd4ii/image/upload/v1797501451/IMG-20260925-WA0387_2_kghrpk.jpg)
- [Certificate #2](https://res.cloudinary.com/dnxjhd4ii/image/upload/v1797501428/file_00000000c6608211a61e2a700072c153_nenfm0.png)

---

## 📂 Structure

```text
skydev-portofolio/
├── api/
│   └── chat.js        # Serverless AI proxy (bansos.gratis + rate limit)
├── index.html         # Main portfolio + Certificates + SEO/JSON-LD
├── chat.html          # Sky AI interface + model selector
├── llms.txt           # Structured context for AI crawlers
├── sitemap.xml        # Search engine sitemap
├── robots.txt         # Crawler directives
├── vercel.json        # Vercel config & headers
└── README.md
```

---

## 🤝 Contact & Collaboration

Punya saran project, ide kolaborasi, atau mau diskusi?
- **Telegram:** [@sekaynotdev](https://t.me/sekaynotdev)
- **Email:** [hello@skaydev.qqc.me](mailto:hello@skaydev.qqc.me)
- **GitHub:** [@skyyy0](https://github.com/skyyy0)

---

<div align="center">
  <sub>Built with focus by <strong>Sky (SkyDev)</strong> • Indonesia</sub>
</div>
