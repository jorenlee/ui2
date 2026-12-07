<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from "vue";
import TUKIB from "~/components/TUKIB.vue";
import OERAnnouncement from "~/components/OERAnnouncement.vue";
import RCACallToAction from "~/components/RCACallToAction.vue";
import UniversityAnnouncementCallToAction from "~/components/UniversityAnnouncementCallToAction.vue";
import AnimoRunStoreCallToAction from "~/components/AnimoRunStoreCallToAction.vue";

const announcements = [
    {
  label: 'Animo Run Store', component: AnimoRunStoreCallToAction   
  },
  { label: 'TUKIB', component: TUKIB },
  { label: 'OER', component: OERAnnouncement },
  { label: 'RCA', component: RCACallToAction },
  { label: 'Announcements', component: UniversityAnnouncementCallToAction }, 
];
const activeAnnouncement = ref(0);
const announcementsHovered = ref(false);
const announcementsFocused = ref(false);
const announcementsRotating = computed(() => !announcementsHovered.value && !announcementsFocused.value);
const announcementSlides = ref(null);
const announcementFragments = ref(null);
const announcementTransitioning = ref(false);
const announcementDirection = ref(1);
let announcementTimer;
let announcementTransitionTimer;

function createAnnouncementFragments() {
  const slides = announcementSlides.value;
  const overlay = announcementFragments.value;
  const source = slides?.children[activeAnnouncement.value];
  if (!source || !overlay) return false;

  const { width, height } = slides.getBoundingClientRect();
  if (!width || !height) return false;
  const columns = width < 760 ? 4 : 6;
  const rows = width < 760 ? 3 : 4;
  const fragment = document.createDocumentFragment();

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const piece = document.createElement('div');
      piece.className = 'hero-announcement-piece';
      const left = width * column / columns;
      const top = height * row / rows;
      Object.assign(piece.style, {
        left: `${left}px`, top: `${top}px`,
        width: `${width / columns + 0.5}px`, height: `${height / rows + 0.5}px`,
      });
      piece.style.setProperty('--piece-delay', `${(column + row) * 28}ms`);

      // Static, temporary copies let the actual content break into pieces.
      // Components remain mounted only once; copied controls stay inert.
      const snapshot = source.cloneNode(true);
      snapshot.className = 'hero-announcement-snapshot';
      snapshot.removeAttribute('id');
      snapshot.removeAttribute('role');
      snapshot.removeAttribute('aria-roledescription');
      snapshot.removeAttribute('aria-label');
      snapshot.setAttribute('aria-hidden', 'true');
      snapshot.setAttribute('inert', '');
      snapshot.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
      Object.assign(snapshot.style, {
        position: 'absolute', left: `${-left}px`, top: `${-top}px`,
        width: `${width}px`, height: `${height}px`, pointerEvents: 'none',
      });
      piece.append(snapshot);
      fragment.append(piece);
    }
  }
  overlay.replaceChildren(fragment);
  return true;
}

function showAnnouncement(direction = 1) {
  if (announcementTransitioning.value) return;
  announcementDirection.value = Math.sign(direction);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reducedMotion && createAnnouncementFragments()) {
    announcementTransitioning.value = true;
    announcementTransitionTimer = setTimeout(() => {
      announcementFragments.value?.replaceChildren();
      announcementTransitioning.value = false;
    }, 1200);
  }
  activeAnnouncement.value = (activeAnnouncement.value + direction + announcements.length) % announcements.length;
}

function navigateAnnouncement(direction) {
  showAnnouncement(direction);
  startAnnouncementTimer();
}

function selectAnnouncement(index) {
  if (index === activeAnnouncement.value) return;
  navigateAnnouncement(index - activeAnnouncement.value);
}

function startAnnouncementTimer() {
  clearInterval(announcementTimer);
  announcementTimer = setInterval(() => {
    if (announcementsRotating.value && !document.hidden) {
      showAnnouncement(1);
    }
  }, 5000);
}

function handleAnnouncementFocusOut(event) {
  announcementsFocused.value = event.currentTarget.contains(event.relatedTarget);
}

onMounted(() => {
  startAnnouncementTimer();
});
onBeforeUnmount(() => {
  clearInterval(announcementTimer);
  clearTimeout(announcementTransitionTimer);
  announcementFragments.value?.replaceChildren();
});

const config = useRuntimeConfig();
const rcaPosts = ref([]);
const failedPhotos = ref([]);
const galleryPaused = ref(false);
const rcaPhotos = computed(() => rcaPosts.value.filter(post => !failedPhotos.value.includes(post.photo_url)));
const galleryItems = computed(() => rcaPhotos.value.length
  ? Array.from({ length: Math.max(12, rcaPhotos.value.length) }, (_, index) => rcaPhotos.value[index % rcaPhotos.value.length])
  : []);
const galleryRequest = new AbortController();

onMounted(async () => {
  try {
    const data = await $fetch(`${String(config.public.apiUrl).replace(/\/$/, '')}/api/rca/posts/`, {
      signal: galleryRequest.signal,
      timeout: 15000,
      retry: 0,
      cache: 'no-store',
    });
    if (!galleryRequest.signal.aborted) {
      rcaPosts.value = Array.isArray(data?.posts)
        ? data.posts.filter(post => post && typeof post.photo_url === 'string' && post.photo_url.trim())
        : [];
    }
  } catch {
    // The invitation remains available when the gallery is empty or offline.
  }
});
onBeforeUnmount(() => galleryRequest.abort());

useHead({
  link: [
    { rel: 'preconnect', href: 'https://lsu-media-styles.sgp1.digitaloceanspaces.com', crossorigin: '' },
    { rel: 'dns-prefetch', href: 'https://lsu-media-styles.sgp1.digitaloceanspaces.com' },
    { rel: 'preconnect', href: 'https://raw.githubusercontent.com', crossorigin: '' },
    { rel: 'dns-prefetch', href: 'https://raw.githubusercontent.com' }
  ]
});


</script>

<template>
  <div class="font-montserrat bg-slate-50 text-slate-800 antialiased">
    <section id="hero" class="relative bg-white">
      <div class="flex flex-col">
        <Header />
        <div
          class="hero-announcements"
          :class="{ 'is-transitioning': announcementTransitioning }"
          :style="{ '--slide-direction': announcementDirection }"
          role="region"
          aria-roledescription="carousel"
          aria-label="Featured announcements"
          @mouseenter="announcementsHovered = true"
          @mouseleave="announcementsHovered = false"
          @focusin="announcementsFocused = true"
          @focusout="handleAnnouncementFocusOut"
        >
          <div class="hero-announcement-tabs" role="group" aria-label="Choose featured announcement">
            <button
              v-for="(announcement, index) in announcements"
              :key="announcement.label"
              type="button"
              class="hero-announcement-tab"
              :class="{ 'is-current': activeAnnouncement === index }"
              :aria-label="`Show ${announcement.label} announcement`"
              :aria-current="activeAnnouncement === index ? 'true' : undefined"
              :aria-controls="`hero-announcement-${index}`"
              :disabled="announcementTransitioning"
              @click.stop.prevent="selectAnnouncement(index)"
            >
              <span class="hero-announcement-tab-line" aria-hidden="true"></span>
            </button>
          </div>
          <div class="hero-announcement-stage">
            <div id="hero-announcement-slides" ref="announcementSlides" class="hero-announcement-slides" :aria-live="announcementsRotating ? 'off' : 'polite'">
              <div
                v-for="(announcement, index) in announcements"
                :id="`hero-announcement-${index}`"
                :key="announcement.label"
                class="hero-announcement-slide"
                :class="{ 'is-active': activeAnnouncement === index }"
                role="group"
                aria-roledescription="slide"
                :aria-label="`${index + 1} of ${announcements.length}: ${announcement.label}`"
                :aria-hidden="activeAnnouncement !== index"
                :inert="activeAnnouncement !== index"
              >
                <component :is="announcement.component" />
              </div>
            </div>
            <div ref="announcementFragments" class="hero-announcement-fragments" aria-hidden="true" inert></div>
            <button
              type="button"
              class="hero-announcement-arrow hero-announcement-arrow-left"
              aria-label="Previous announcement"
              aria-controls="hero-announcement-slides"
              :disabled="announcementTransitioning"
              @click.stop.prevent="navigateAnnouncement(-1)"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m14 6-6 6 6 6" stroke-linecap="round" stroke-linejoin="round" /></svg>
            </button>
            <button
              type="button"
              class="hero-announcement-arrow hero-announcement-arrow-right"
              aria-label="Next announcement"
              aria-controls="hero-announcement-slides"
              :disabled="announcementTransitioning"
              @click.stop.prevent="navigateAnnouncement(1)"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m10 6 6 6-6 6" stroke-linecap="round" stroke-linejoin="round" /></svg>
            </button>
          </div>
        </div>
      </div>
      <!-- <div class="relative w-full overflow-hidden bg-white">
        <img
          src="https://lsu-media-styles.sgp1.digitaloceanspaces.com/LANDSCAPE%20CROPPED.jpg"
          alt="La Salle Students Banner"
          class="w-full h-auto object-cover object-top sm:object-center block min-h-[180px] sm:min-h-[350px] lg:min-h-[550px] lg:-mt-20"
          loading="eager"
          fetchpriority="high"
        />
        <div class="absolute inset-x-0 top-0 pt-2 sm:pt-6 lg:pt-12 px-2 sm:px-8 z-10">
          <div class="max-w-7xl mx-auto flex items-center justify-center gap-2 sm:gap-6 lg:pl-48">
            <div class="flex items-center shrink-0">
              <img
                src="https://lsu-media-styles.sgp1.digitaloceanspaces.com/20th%20Anniversary%20Emerald%20Logos-20260618T012425Z-3-001/20th%20Anniversary%20Emerald%20Logos/Emerald%20with%20Theme%20-%20Green.png"
                alt="20th Anniversary Logo"
                class="h-6 sm:h-12 lg:h-24 w-auto object-contain transition-transform duration-300 hover:scale-105"
              />
            </div>
            <div class="text-center shrink-0">
              <img
                src="https://lsu-media-styles.sgp1.digitaloceanspaces.com/Logos/Corporate%20Logo%20New/Corporate%20Logo-Tagline.png"
                alt="La Salle Ozamiz - Reshaping Futures"
                class="h-5 sm:h-10 lg:h-20 w-auto object-contain mx-auto transition-transform duration-300 hover:scale-105"
              />
            </div>
          </div>
        </div>
        <div class="absolute inset-x-0 bottom-0 h-12 sm:h-24 bg-gradient-to-t from-slate-900/15 to-transparent pointer-events-none"></div>
      </div> -->
      <!-- <section id="animo-run-banner" class="relative w-full overflow-hidden bg-white">
          <img
            src="https://lsu-media-styles.sgp1.digitaloceanspaces.com/LSU%20Enrollment%20AY2627%20White%20BG.webp"
            alt="Enrollment for AY2627"
            class="w-full h-auto object-contain"
          />
      </section> -->
      <div class="lg:hidden w-full z-20">
        <Shortcuts />
      </div>
    </section>
    <section id="news" class="relative bg-white lg:pt-16 pt-6">
      <div class="absolute top-0 left-0 w-full overflow-hidden leading-[0] pointer-events-none">
        <svg viewBox="0 0 1200 40" xmlns="http://www.w3.org/2000/svg" class="w-full h-8 fill-slate-50">
          <path d="M0,20 C300,60 900,-20 1200,20 L1200,0 L0,0 Z" />
        </svg>
      </div>
      <div class="max-w-7xl mx-auto px-4 sm:px-6 pb-2">
        <div class="flex items-center gap-3 mb-1">
          <span class="w-1 h-6 rounded-full bg-gradient-to-b from-emerald-700 to-teal-500"></span>
          <span class="text-xs font-bold uppercase tracking-[0.18em] text-emerald-800">Campus Updates</span>
        </div>
      </div>
      <BlogPosting />
    </section>
    <section id="sustainability" class="relative bg-slate-50 py-2">
      <div class="w-11/12 mx-auto my-10">
        <div class="flex items-center gap-3 mb-1">
          <span class="w-1 h-6 rounded-full bg-gradient-to-b from-teal-600 to-emerald-400"></span>
          <span class="text-xs font-bold uppercase tracking-[0.18em] text-teal-800">Sustainability</span>
        </div>
      </div>
      <SDG />
    </section>



    <TINGOG />


    <section id="calendar" class="bg-white py-2 sm:py-4">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-0">
        <div class="flex items-center gap-3 mb-1">
          <span class="w-1 h-6 rounded-full bg-gradient-to-b from-blue-600 to-sky-400"></span>
          <span class="text-xs font-bold uppercase tracking-[0.18em] text-blue-800">Academic Schedule</span>
        </div>
      </div>
      <UniversityCalendar />
    </section>
    <section id="faqs" class="bg-slate-50 py-2">
      <!-- Section label -->
      <div class="max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-0">
        <div class="flex items-center gap-3 mb-1">
          <span class="w-1 h-6 rounded-full bg-gradient-to-b from-violet-600 to-purple-400"></span>
          <span class="text-xs font-bold uppercase tracking-[0.18em] text-violet-800">Help & Support</span>
        </div>
      </div>
      <FAQs />
    </section>
    <section id="partners" class="bg-white border-t border-slate-100">
      <NetworkLogo class="py-6 sm:py-10" />
    </section>
    <Footer />

  </div>
</template>

<style scoped>
.hero-announcements {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  background: #082f25;
}

.hero-announcement-tabs {
  display: flex;
  background: #08251e;
}

.hero-announcement-tab {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 5px;
  border: 0;
  background: transparent;
  color: #9ca3af;
  font-size: clamp(.625rem, 1.2vw, .75rem);
  font-weight: 600;
  letter-spacing: .06em;
  text-transform: uppercase;
}

.hero-announcement-tab-line {
  position: absolute;
  inset: auto 0 0;
  height: 10px;
  border-radius: 3px 3px 0 0;
  background: #d1d5db33;
  transition: background 250ms ease, box-shadow 250ms ease;
}

.hero-announcement-tab.is-current,
.hero-announcement-tab:hover { color: #e5e7eb; }
.hero-announcement-tab.is-current .hero-announcement-tab-line {
  background: #e5e7eb;
  box-shadow: 0 0 10px #e5e7eb30;
}
.hero-announcement-tab:focus-visible { outline: 2px solid #e5e7eb; outline-offset: -4px; }
.hero-announcement-tab:disabled { cursor: wait; }

.hero-announcement-stage {
  position: relative;
  isolation: isolate;
  overflow: hidden;
}

.hero-announcement-slides {
  /* Keep nested image sliders and their links below the hero controls. */
  position: relative;
  z-index: 0;
  isolation: isolate;
  display: flow-root;
  overflow: hidden;
}

.hero-announcement-slide {
  /* Only the active slide determines height; hidden slides stay mounted. */
  position: absolute;
  inset: 0 0 auto;
  display: flow-root;
  width: 100%;
  min-width: 0;
  visibility: hidden;
  opacity: 0;
  pointer-events: none;
}

.hero-announcement-slide.is-active {
  position: relative;
  inset: auto;
  visibility: visible;
  opacity: 1;
  pointer-events: auto;
}

.is-transitioning .hero-announcement-slide.is-active {
  animation: hero-announcement-enter 950ms cubic-bezier(.2, .7, .2, 1) both;
}

.hero-announcement-fragments {
  position: absolute;
  z-index: 2;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  perspective: 1600px;
}

/* Pieces are temporary DOM snapshots, so these selectors must reach them. */
.hero-announcement-fragments :deep(.hero-announcement-piece) {
  position: absolute;
  overflow: hidden;
  backface-visibility: hidden;
  transform-origin: center;
  will-change: transform, opacity;
  animation: hero-announcement-tile-out 800ms cubic-bezier(.45, 0, .2, 1) both;
  animation-delay: var(--piece-delay);
}

.hero-announcement-arrow {
  position: absolute;
  z-index: 3;
  pointer-events: auto;
  top: 50%;
  display: grid;
  place-items: center;
  width: clamp(2.75rem, 4vw, 3.5rem);
  height: clamp(2.75rem, 4vw, 3.5rem);
  border: 1px solid #ffffff80;
  border-radius: 50%;
  background: #041e18c9;
  color: #fff;
  box-shadow: 0 6px 24px #0003, inset 0 1px 0 #ffffff26;
  backdrop-filter: blur(12px);
  transform: translateY(-50%);
  transition: background 180ms ease, border-color 180ms ease;
}

.hero-announcement-arrow-left { left: clamp(.5rem, 1.25vw, 1.5rem); }
.hero-announcement-arrow-right { right: clamp(.5rem, 1.25vw, 1.5rem); }
.hero-announcement-arrow svg { width: 1.5rem; height: 1.5rem; pointer-events: none; }
.hero-announcement-arrow:hover { background: #175b3e; border-color: #e5c578; }
.hero-announcement-arrow:disabled { cursor: wait; }
.hero-announcement-arrow:focus-visible { outline: 3px solid #e5c578; outline-offset: 4px; }

@keyframes hero-announcement-enter {
  from { opacity: .5; transform: translateX(calc(var(--slide-direction) * 1.5rem)) scale(1.025); }
  to { opacity: 1; transform: translateX(0) scale(1); }
}

@keyframes hero-announcement-tile-out {
  0%, 15% { opacity: 1; transform: rotateY(0) scale(1); }
  100% { opacity: 0; transform: rotateY(calc(var(--slide-direction) * -85deg)) scale(.65); }
}

@media (max-width: 1023px) {
  .hero-announcement-stage :deep(#rca-banner) {
    height: auto;
    min-height: 0;
  }

  .hero-announcement-stage :deep(#rca-banner > div > div:not([aria-hidden])) {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 2rem;
    padding: 2rem 1.25rem;
  }

  .hero-announcement-stage :deep(#rca-banner h2) {
    font-size: clamp(2rem, 6vw, 3rem);
    line-height: 1.15;
  }

  .hero-announcement-stage :deep(#rca-banner p) {
    font-size: .875rem;
    line-height: 1.65;
  }

  .hero-announcement-stage :deep(#rca-banner figure) {
    width: min(13rem, 65vw);
  }

  .hero-announcement-stage :deep(#rca-banner figure img) {
    max-height: 24rem;
    object-fit: contain;
  }
}

@media (max-width: 760px) {
  .hero-announcement-stage :deep(#tukib-announcement),
  .hero-announcement-stage :deep(#oer-announcement),
  .hero-announcement-stage :deep(#rca-banner) {
    height: auto;
    min-height: 0;
    padding-bottom: 3.5rem;
  }

  .hero-announcement-stage :deep(#tukib-banner-title) {
    font-size: clamp(2.75rem, 11vw, 4.5rem);
  }

  .hero-announcement-stage :deep(.metau-shell) {
    width: calc(100% - 2rem);
    gap: 1.5rem;
  }

  .hero-announcement-stage :deep(.metau-grid) {
    gap: 2rem;
  }

  .hero-announcement-stage :deep(.metau-copy h2) {
    font-size: clamp(2rem, 8vw, 3rem);
  }

  .hero-announcement-stage :deep(.metau-art-caption) {
    gap: clamp(.75rem, 4vw, 1.5rem);
  }

  .hero-announcement-stage :deep(#announcements > div) {
    padding: 2rem 1rem 3.5rem;
  }

  .hero-announcement-stage :deep(#announcements .slider) {
    padding-top: 1.5rem;
  }

  .hero-announcement-stage :deep(#announcements .testimonials) {
    height: clamp(18rem, 110vw, 30rem);
    min-height: 0;
  }

  .hero-announcement-stage :deep(#announcements .testimonials .item) {
    width: min(100%, 28rem);
    height: 100%;
  }

  .hero-announcement-stage :deep(#announcements .testimonials .item a) {
    display: block;
    width: 100%;
    height: 100%;
  }

  .hero-announcement-stage :deep(#announcements .testimonials .item img) {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .hero-announcement-arrow {
    top: auto;
    bottom: .75rem;
    transform: none;
  }
}

.rca-gallery-track {
  display: flex;
  width: max-content;
  animation: rca-gallery-scroll 90s linear infinite;
}

.rca-gallery-group {
  display: flex;
  min-width: 100vw;
  flex-shrink: 0;
  gap: 1rem;
  padding-right: 1rem;
}

.rca-gallery-card {
  width: clamp(14rem, 22vw, 21rem);
  height: clamp(10rem, 20vh, 15rem);
}

.rca-gallery:hover .rca-gallery-track,
.rca-gallery:focus-within .rca-gallery-track,
.rca-gallery-paused .rca-gallery-track {
  animation-play-state: paused;
}

@keyframes rca-gallery-scroll {
  to {
    transform: translateX(-50%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .hero-announcement-slide {
    transition: none;
    transform: none;
  }

  .is-transitioning .hero-announcement-slide.is-active,
  .hero-announcement-fragments :deep(.hero-announcement-piece) {
    animation: none;
  }

  .hero-announcement-fragments { display: none; }
  .hero-announcement-arrow { transition: none; }
  .hero-announcement-tab-line { transition: none; }

  .rca-gallery-track {
    animation: none;
    width: 100%;
  }

  .rca-gallery-group {
    min-width: 0;
    width: 100%;
    overflow-x: auto;
    padding: 0.25rem 1.25rem;
  }

  .rca-gallery-group[aria-hidden="true"],
  .rca-gallery-card[data-duplicate="true"],
  .rca-gallery-toggle {
    display: none;
  }
}
</style>
