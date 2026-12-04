---
name: Obsidian Signal
colors:
  surface: '#111319'
  surface-dim: '#111319'
  surface-bright: '#373940'
  surface-container-lowest: '#0c0e14'
  surface-container-low: '#191b22'
  surface-container: '#1e1f26'
  surface-container-high: '#282a30'
  surface-container-highest: '#33343b'
  on-surface: '#e2e2eb'
  on-surface-variant: '#cdc2d8'
  inverse-surface: '#e2e2eb'
  inverse-on-surface: '#2e3037'
  outline: '#968da1'
  outline-variant: '#4b4455'
  surface-tint: '#d4bbff'
  primary: '#d4bbff'
  on-primary: '#41008b'
  primary-container: '#8a3ffc'
  on-primary-container: '#faf1ff'
  inverse-primary: '#7825ea'
  secondary: '#d3fbff'
  on-secondary: '#00363a'
  secondary-container: '#00eefc'
  on-secondary-container: '#00686f'
  tertiary: '#ffb0cd'
  on-tertiary: '#640039'
  tertiary-container: '#cb2c7f'
  on-tertiary-container: '#fff1f4'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#ebdcff'
  primary-fixed-dim: '#d4bbff'
  on-primary-fixed: '#270058'
  on-primary-fixed-variant: '#5d00c2'
  secondary-fixed: '#7df4ff'
  secondary-fixed-dim: '#00dbe9'
  on-secondary-fixed: '#002022'
  on-secondary-fixed-variant: '#004f54'
  tertiary-fixed: '#ffd9e4'
  tertiary-fixed-dim: '#ffb0cd'
  on-tertiary-fixed: '#3e0022'
  on-tertiary-fixed-variant: '#8c0053'
  background: '#111319'
  on-background: '#e2e2eb'
  surface-variant: '#33343b'
typography:
  display-hero:
    fontFamily: Space Grotesk
    fontSize: 56px
    fontWeight: '700'
    lineHeight: 64px
    letterSpacing: -0.03em
  display-hero-mobile:
    fontFamily: Space Grotesk
    fontSize: 36px
    fontWeight: '700'
    lineHeight: 44px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Space Grotesk
    fontSize: 32px
    fontWeight: '600'
    lineHeight: 40px
    letterSpacing: -0.02em
  headline-lg-mobile:
    fontFamily: Space Grotesk
    fontSize: 26px
    fontWeight: '600'
    lineHeight: 32px
    letterSpacing: -0.01em
  headline-md:
    fontFamily: Space Grotesk
    fontSize: 22px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Space Grotesk
    fontSize: 18px
    fontWeight: '500'
    lineHeight: 24px
  body-lg:
    fontFamily: Geist
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 26px
  body-md:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 22px
  body-sm:
    fontFamily: Geist
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 18px
  label-code:
    fontFamily: JetBrains Mono
    fontSize: 13px
    fontWeight: '500'
    lineHeight: 16px
    letterSpacing: 0.02em
  label-metric:
    fontFamily: JetBrains Mono
    fontSize: 11px
    fontWeight: '600'
    lineHeight: 14px
    letterSpacing: 0.05em
  caption:
    fontFamily: Geist
    fontSize: 11px
    fontWeight: '500'
    lineHeight: 14px
    letterSpacing: 0.02em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1.5rem
  margin: 2rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2.5rem
---

## Brand & Style

The design system establishes a high-fidelity, atmospheric dark environment built for audiophiles, broadcast creators, and telecom audio engineers. It merges technical precision with the visceral energy of high-end acoustic hardware and live spectrum analysis.

### Visual Language & Aesthetic Direction
- **Hyper-Modern Audio-Technical:** Inspired by rack-mounted mastering units, waveform analyzers, and modular synthesis equipment.
- **Atmospheric Obsidian Space:** Deep, layered charcoal-black surfaces eliminate glare, focus the eye on playback signals, and frame rich media assets.
- **Luminescent Accent Accents:** Precision neon frequency highlights (electric violet and laser cyan) indicate dynamic audio presence, live streaming states, and interactive thresholds.
- **Controlled Glass Dynamics:** Frosted dark-tinted backdrops prevent visual clutter while maintaining spatial context beneath floating controllers, waveform scrubs, and channel strips.

## Colors

The palette operates strictly within an ultra-dark spectrum to reduce optical fatigue during extended listening and streaming sessions.

### Functional Roles
- **Primary (`#8A3FFC` - Electric Violet):** The focal signature. Used for primary CTAs, active audio tracks, active equalizer bands, and key user actions.
- **Secondary (`#00F0FF` - Deep Neon Cyan):** Signal and data indicators. Denotes live broadcasts, active telemetry, high-bitrate streaming feeds, and active biometric/passkey states.
- **Tertiary (`#EC4899` - Luminescent Magenta):** Live stream markers, peak clipping indicators, alerts, and promotional highlight banners.
- **Neutral Base (`#0F1117` - Obsidian Charcoal):** The bedrock canvas. Accompanied by surface steps (`#161922`, `#1F2432`, and `#2B3144`) to convey layer depth without pure black voids.
- **Signal Text & Monospace Tints:** High-contrast cool whites (`#F8FAFC`) for headlines, muted steel tones (`#94A3B8`) for telemetry labels and secondary copy.

## Typography

The typographic hierarchy blends architectural sharpness with technical utility:

- **Display & Headings (Space Grotesk):** Gives a distinctive, tech-forward editorial personality. Display sizes use tight tracking (`-0.03em`) to mimic audio equipment hardware logos and channel names.
- **Interface & Content (Geist):** Clean, neutral, high-legibility geometric sans-serif tuned for dense UI, playlist viewports, and narrative podcast descriptions.
- **Audio Telemetry & Timecodes (JetBrains Mono):** Reserved for technical metadata, bitrates (e.g., `320 kbps AAC`), sample rates (`96 kHz / 24-bit`), live decibel meters, duration stamps, and verification code inputs.

## Layout & Spacing

The layout structure is engineered around persistent playback docks, live multi-track telemetry, and modular dashboard widgets.

### Grid & Canvas Structure
- **Desktop (12 Columns):** 24px gutters, dynamic side margins (minimum 32px up to 1440px max-width container). Accommodates three-pane layouts: Left Nav / Hub (256px fixed), Central Stream Grid (fluid), Right Audio Inspector / EQ (320px fixed).
- **Tablet (8 Columns):** 16px gutters, 24px margins. Collapses inspector into slide-out drawer sheets; central feed retains priority.
- **Mobile (4 Columns):** 12px gutters, 16px margins. Persistent bottom playback bar (64px safe-area fixed) docked beneath viewports.

### Spacing Philosophy
- Use compact spatial tokens (`space-xs`, `space-sm`) inside transport toolbars, mixer faders, and equalizer strips.
- Use wide spacing (`space-lg`, `space-xl`) between distinct channel groups, station categories, and authentication containers to maintain an unhurried, luxury tech feeling.

## Elevation & Depth

Visual hierarchy uses subtle glowing perimeters, luminous back-diffusion, and dark stacked surfaces rather than heavy drop shadows.

### Elevation Levels
- **Base Level (Canvas):** Pure `#0F1117`. Flat background for main layout containers and waveform canvases.
- **Surface Level 1 (Panels & Cards):** Surface `#161922` with a 1px border colored `rgba(255, 255, 255, 0.06)`.
- **Surface Level 2 (Floating Modals & Overlays):** Surface `#1F2432` with a 1px border colored `rgba(138, 63, 252, 0.25)` and a subtle ambient outer shadow: `0 8px 32px rgba(0, 0, 0, 0.6)`.
- **Active / Streaming State (Glow Elevation):** Elements actively outputting signal (e.g., active audio player, tuned-in frequency) receive a directed aura: `0 0 24px -4px rgba(0, 240, 255, 0.25)`.
- **Backdrop Blurs:** Modal backdrops and bottom navigation transport bars use `backdrop-filter: blur(16px)` over `rgba(15, 17, 23, 0.8)`.

## Shapes

The geometric framework employs controlled corner radii to soften dark industrial forms without losing precision.

- **Base Radius (`0.5rem` / 8px):** Applied to standard interactive controls, input fields, dropdown menus, and biometric key containers.
- **Large Radius (`1rem` / 16px):** Applied to stream station cards, channel headers, audio waveforms, and modal dialogs.
- **Pill Radius (`9999px`):** Reserved exclusively for live tags, frequency badges (`98.5 FM`, `HD AUDIO`), active play pills, and avatar anchors.

## Components

### Buttons
- **Primary:** Electric violet background (`#8A3FFC`) with crisp white text, 1px subtle highlight top-border (`rgba(255, 255, 255, 0.3)`). Hover initiates a continuous violet-to-cyan glow aura (`box-shadow: 0 0 16px rgba(138, 63, 252, 0.4)`).
- **Secondary / Ghost:** Transparent background, `#1F2432` fill on hover, bordered with `rgba(255, 255, 255, 0.12)`.
- **Icon Transport Controls:** Circular (`44px` diameter) controls for Play/Pause, Rewind, and Skip. The Master Play toggle uses an electric violet fill with a deep cyan ring indicator.

### Form Inputs & Authentication
- **Text & Secret Fields:** Surface fill `#161922`, 1px border `rgba(255, 255, 255, 0.1)`. Focus state illuminates the border with `#8A3FFC` accompanied by an outer `0 0 0 3px rgba(138, 63, 252, 0.2)` ring.
- **Verification Code / OTP:** Monospaced (`JetBrains Mono`), individual 48x56px rectangular cells. Active input cell displays a blinking cyan cursor with a matching bottom-border glow.
- **Biometric Passkey Button:** Dedicated credential component featuring an iridescent glass backdrop, a dynamic fingerprint/FaceID glyph in `#00F0FF`, and dual-line authentication status copy ("Passkey Ready • Touch Sensor").
- **Social Logins:** Dark tactile tiles with 1px borders, subtle monochrome brand icons, and active state transitions to `#1F2432`.

### Chips & Badges
- **Live Stream Indicator:** Pill shape with a pulse dot (`#EC4899`) alternating between scale 1.0 and 1.25, accompanied by uppercase mono tracking.
- **Codec / Frequency Badges:** Minimalist dark containers (`#1F2432`) with a cyan border `rgba(0, 240, 255, 0.3)` displaying technical tags (e.g., `FLAC 24/192`, `DOLBY ATMOS`).

### Cards & Channel Strips
- **Broadcast Station Card:** Obsidian base `#161922` wrapped with a 1px border. Artwork displays in 1:1 aspect ratio with an embedded micro-waveform indicator that animates on play. Hover slightly expands artwork scale with a soft purple ambient backlight.
- **Telemetry Channel Strip:** Horizontal list card showing broadcast frequency, station name, current track info, signal quality meter, and quick-action mute/tune buttons.

### Checkboxes & Radio Buttons
- Custom square (`checkbox`) and circle (`radio`) controls with a deep `#161922` well. Selected state features an interior glow fill of `#00F0FF` with a deep obsidian check icon.