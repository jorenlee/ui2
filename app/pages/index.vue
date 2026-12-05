<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from "vue";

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
        <section id="rca-banner" aria-labelledby="rca-banner-title"
          class="border-b-4 border-[#c9b878] via-[#f3e9ca] to-emerald-700 relative isolate flex items-center overflow-hidden bg-[#082e21] text-white">
          <div class="w-full">
            <div aria-hidden="true"
              class="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,#36734c80,transparent_60%),linear-gradient(115deg,transparent_50%,#b9a36312)]">
            </div>
            <div aria-hidden="true"
              class="pointer-events-none absolute -right-24 -top-40 h-[30rem] w-[30rem] rounded-full border border-[#c9b878]/20">
            </div>
            <div aria-hidden="true"
              class="pointer-events-none absolute -bottom-64 right-12 h-[30rem] w-[30rem] rounded-full border border-[#c9b878]/10">
            </div>
            <div class="relative mx-auto w-full max-w-7xl flex content-center px-5 py-8 lg:gap-12 gap-3">
              <div class="lg:pr-44">
                <div class="flex items-center  h-full">
                  <div class="">
                    <p
                      class="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm font-semibold tracking-wide text-[#e7d9aa]">

                      <span>December 2&ndash;5, 2026</span>
                      <span class="rounded-full border border-[#c9b878]/40 px-3 py-1">#RCA2026</span>

                    </p>




                    <h2 id="rca-banner-title"
                      class="mt-3 text-xs font-extrabold leading-tight tracking-tight sm:text-5xl lg:text-5xl">


                      Risk, Compliance and Audit
                      <br />
                      <span class="font-serif font-normal  text-[#e7d9aa]">

                        General Assembly


                      </span>
                    </h2>


                    <div class="relative mt-6 flex flex-col items-start">

                      <p class="lg:text-base text-xs lg:leading-relaxed text-emerald-50/90 lg:whitespace-nowrap lg:mb-0 mb-5">
                        One Lasallian community, seen through your lens.


                        Explore the assembly gallery and add your favorite memories.
                      </p>
                      <p class="text-sm font-semibold uppercase tracking-[0.14em] text-emerald-100">Shared moments.
                        Lasting connections.</p>
                      <p
                        class="lg:text-xl text-xs font-bold leading-snug lg:mt-10 mt-3 lg:text-left text-center w-full">
                        Be part of the memory wall.</p>

                      <NuxtLink to="/rca"
                        class="mt-5 inline-flex min-h-[48px] w-full items-center justify-center gap-3 rounded-full bg-[#e7d9aa] px-6 py-3 lg:text-base text-xs font-bold text-[#082e21] shadow-lg transition-colors hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e7d9aa] sm:w-auto ">
                        <svg aria-hidden="true" class="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none"
                          stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                          <path
                            d="M14.5 4h-5L7.5 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3.5l-2-3Z" />
                          <circle cx="12" cy="13" r="4" />
                        </svg>
                        Explore &amp; share moments
                      </NuxtLink>

                    </div>

                  </div>

                </div>

              </div>
              <figure class="mx-auto w-44 max-w-full sm:w-52 lg:w-56 xl:w-60">
                <img src="https://lsu-media-styles.sgp1.digitaloceanspaces.com/DLSP2026.jpg"
                  alt="School logos of the De La Salle Philippines Lasallian community" width="360" height="720"
                  class="block h-auto w-full rounded-xl border border-[#c9b878]/30 shadow-2xl" decoding="async" />
              </figure>
            </div>
            <!-- <section v-if="rcaPhotos.length" aria-label="Photos from the RCA memory wall" class="rca-gallery relative w-full pb-6 sm:pb-8 hidden" :class="{ 'rca-gallery-paused': galleryPaused }">
          <div class="mx-auto mb-4 flex max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
            <p class="text-sm font-semibold tracking-wide text-[#e7d9aa]">From our community, with memories.</p>
            <button type="button" class="rca-gallery-toggle inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border border-white/30 px-4 text-sm text-emerald-50 transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e7d9aa]" :aria-pressed="galleryPaused" @click="galleryPaused = !galleryPaused">
              <svg aria-hidden="true" class="h-4 w-4" viewBox="0 0 16 16" fill="currentColor">
                <path v-if="galleryPaused" d="m5 3 8 5-8 5V3Z" />
                <path v-else d="M4 3h3v10H4zm5 0h3v10H9z" />
              </svg>
              {{ galleryPaused ? 'Resume gallery' : 'Pause gallery' }}
            </button>
          </div>
          <div class="overflow-hidden">
            <div class="rca-gallery-track">
              <div v-for="copy in 2" :key="copy" class="rca-gallery-group" :aria-hidden="copy === 2 ? true : undefined" :inert="copy === 2 ? '' : null">
                <NuxtLink v-for="(post, index) in galleryItems" :key="`${post.id}-${index}`" to="/rca" class="rca-gallery-card group relative block shrink-0 overflow-hidden rounded-xl border border-white/20 bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e7d9aa]" :tabindex="copy === 2 || index >= rcaPhotos.length ? -1 : 0" :aria-hidden="index >= rcaPhotos.length ? true : undefined" :data-duplicate="index >= rcaPhotos.length ? true : undefined">
                  <img :src="post.photo_url" :alt="post.caption || `RCA memory shared by ${post.display_name || 'the community'}`" class="h-full w-full object-cover" decoding="async" @error="failedPhotos.push(post.photo_url)" />
                  <div class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-4 pb-3 pt-10">
                    <p class="truncate text-sm font-semibold text-white">{{ post.display_name || 'RCA community' }}</p>
                  </div>
                </NuxtLink>
              </div>
            </div>
          </div>
        </section> -->

          </div>

        </section>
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
    <TUKIB />
    <OERAnnouncement />
    <TINGOG />

    <section id="announcements" class="relative overflow-hidden">
      <div class="bg-gradient-to-br from-[#031d03] via-[#042804] to-[#073a07] pt-12 sm:py-16 px-4 sm:px-6">
        <div class="absolute -top-20 -right-20 w-72 h-72 bg-emerald-600/10 rounded-full blur-3xl pointer-events-none">
        </div>
        <div class="absolute -bottom-20 -left-20 w-72 h-72 bg-teal-500/10 rounded-full blur-3xl pointer-events-none">
        </div>
        <div
          class="max-w-7xl mx-auto relative z-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <span
              class="inline-flex items-center gap-2 px-3 py-1 bg-emerald-900/80 text-emerald-300 text-xs font-bold uppercase tracking-widest rounded-full border border-emerald-700/40 mb-3">
              <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
              Live Updates
            </span>
            <h2 class="text-2xl sm:text-3xl font-extrabold text-white tracking-tight leading-tight">
              University <span
                class="text-transparent bg-clip-text bg-gradient-to-r from-emerald-300 to-teal-200">Announcements</span>
            </h2>
            <p class="text-emerald-200/70 text-xs sm:text-sm mt-1">
              Stay updated with the latest news from La Salle University Ozamiz.
            </p>
          </div>
        </div>
        <div class="mx-auto relative z-10">
          <Slider />
        </div>
      </div>
    </section>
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
