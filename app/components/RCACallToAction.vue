<template>
    <div>
            <section id="rca-banner" aria-labelledby="rca-banner-title"
          class="border-b-4 border-[#c9b878] via-[#f3e9ca] lg:py-20 to-emerald-700 relative isolate flex items-center overflow-hidden bg-[#082e21] text-white">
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
</template>