<template>
    <div>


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
    
    </div>
</template>