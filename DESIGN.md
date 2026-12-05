# Toli design directions (v2, 11 Nov 2026)

The v1 "Night Drive" look (flat line-art car on dark cards) was rejected as too plain. v2 starts from what the most-viewed references have in common: **photoreal car imagery with depth** (cinematic light, glass, studio reflections), very large confident numbers, and one signature visual system.

Live mock-ups (desktop + 2 phone screens each): **http://localhost:8000/directions.html** (source: `web/public/directions.html`).

## Research set
I ranked 40 Dribbble shots across 12 searches (automotive HMI, car dashboard, EV app, spatial/visionOS, glassmorphism, bento grid, fintech 3D, AI agent, dark 3D, car configurator) by views, and added Behance's most-appreciated automotive projects.

| Reference | Views | Used in |
|---|---|---|
| [car dashboard concept / carwhisperer](https://dribbble.com/shots/27798376-car-dashboard-concept-carwhisperer) | 454k | B |
| [Car UI Dashboard](https://dribbble.com/shots/18021625-Car-UI-Dashboard) | 397k | B |
| [Apple Vision Pro Spatial E-Commerce](https://dribbble.com/shots/21690956-Apple-Vision-Pro-Spatial-E-Commerce-Website-Design-Exploration) | 344k | A |
| [Car Dashboard Components](https://dribbble.com/shots/23378013-Car-Dashboard-Components) | 246k | C |
| [VisionOS App Explorations](https://dribbble.com/shots/21723869-VisionOS-App-Explorations) | 218k | A |
| [Volkswagen Configurator](https://dribbble.com/shots/22145211-Volkswagen-Configurator-ar-Customiser) | 136k | C |
| [Dashboard UI for Automotive HMI](https://dribbble.com/shots/21678760-Dashboard-UI-Design-for-Automotive-HMI-Systems) | 127k | B |
| [Bento 2.0](https://dribbble.com/shots/23625635-Bento-2-0) / [Bento Grid 2.0](https://dribbble.com/shots/23757646-Bento-Grid-2-0) | 127k / 107k | C |
| [Smart Home visionOS](https://dribbble.com/shots/22163085-Smart-Home-visionOS) / [Steary spatial UI](https://dribbble.com/shots/21891328-Steary-Stream-App-Spatial-UI-Concept) | 123k / 115k | A |
| Behance: [FROST HMI](https://www.behance.net/gallery/255336579/FROST-HMI-for-Extreme-Terrain-Mobility), [APEX Automotive](https://www.behance.net/gallery/258128975/APEX-AUTOMOTIVE-The-Future-of-Electric-Performance), [CHROMA hypercar site](https://www.behance.net/gallery/258083553/CHROMA-Electric-Hypercar-Website-Design-Development) | most appreciated this week | B, C |

## The three directions
| | A · Spatial Glass | B · Cockpit HUD | C · Bento Showroom |
|---|---|---|---|
| Mood | Calm, premium, Apple-grade | Sci-fi instrument cluster | Bright editorial showroom + fintech |
| Hero image | Fictional concept SUV on Mumbai's sea-front at blue hour | Matte graphite concept SUV, black reflective studio, cyan light strips | Pearl-white concept SUV on warm grey seamless |
| Surfaces | Frosted glass panels (blur 26px) floating over the photo | Black + thin cyan lines, corner brackets, telemetry strip | White bento tiles + violet / lime / ink accent tiles |
| Type | Inter + *Instrument Serif* italic accent | Space Grotesk + JetBrains Mono labels | Instrument Serif headlines + Space Grotesk numbers |
| Toli Ring becomes | A glowing glass orb | A glowing dial gauge | A violet tile with an avatar stack |
| X-Ray becomes | Glass receipt over a blurred city | Savings speedometer + scan line | Clean white ledger + lime "say this" tile |

## Imagery rules
- Every car is **generated with Gemini image models on Vertex AI** (`tools/gen_art.py`, labelled `app=toli, purpose=design-art`). It is an **original fictional concept SUV**: emblem-free front with a light bar, no logos, badges or plates. The first attempt resembled real models and was discarded.
- Cost so far: 6 image calls.

## Platform (unchanged)
One Vite/React PWA. Phone: floating tab bar. Desktop: wide layout. Installable on Android, iOS and desktop.
