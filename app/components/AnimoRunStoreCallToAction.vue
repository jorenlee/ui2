<script setup>
const STORE_LOGO_SRC = "https://lsu-media-styles.sgp1.digitaloceanspaces.com/20th%20Anniversary%20Emerald%20Logos-20260618T012425Z-3-001/20th%20Anniversary%20Emerald%20Logos/Emerald%20%26%20Theme%20with%20Corp%20Logo.png";
</script>

<template>
    <div>
              <div class="lg:py-32 pb-16 relative overflow-hidden bg-[radial-gradient(ellipse_at_95%_0%,#218557_0%,transparent_62%),linear-gradient(#064a36,#064a36)] text-white shadow-[0_12px_32px_-20px_#064a3670]">
        <div class=" lg:w-9/12 mx-auto relative z-1 grid items-center gap-4 p-[22px] sm:grid-cols-[minmax(0,1fr)_minmax(0,.9fr)] sm:gap-8 sm:px-10 sm:py-9 lg:grid-cols-2 lg:gap-12 max-[359px]:p-5">
          <div class="order-2 min-w-0 sm:order-1">
            <span class="inline-flex items-center gap-[7px] text-[13px] font-[650] text-[#e1f9d1] [&_span]:size-[7px] [&_span]:rounded-full [&_span]:bg-[#c5f291] [&_span]:shadow-[0_0_0_4px_#c5f29118]"><span></span> Open for pre-order</span>
            <p class="mt-[18px] hidden text-xs font-[750] tracking-[.14em] text-[#c3e0cf] sm:block">animorun.lsu.edu.ph</p>
            <h1 class="mt-2.5 text-5xl leading-[.98] font-[950] tracking-[-.065em] sm:text-[clamp(2.5rem,6vw,4.5rem)]">The Emerald<br /><span class="text-[#d2f7a5]">Run.</span></h1>
            <p class="mt-3.5 max-w-[260px] text-[15px] leading-[1.6] text-[#dfede4] sm:mt-[18px] sm:max-w-[380px] sm:text-base sm:leading-[1.65]">Official Animo Run shirts, keepsakes &amp; pet gear. Pick your favorites. Make them yours.</p>
            <a href="https://animorun.lsu.edu.ph/#store-catalog" class="mt-5 hidden min-h-[46px] items-center gap-3 rounded-xl bg-[#d2f7a5] px-[18px] text-sm font-extrabold text-[#143d2a] hover:bg-[#e1ffc0] sm:inline-flex">Explore the collection <StoreIcon name="bag-shopping" aria-hidden="true" /></a>
          </div>
          <div class="relative order-1 mx-auto flex w-full max-w-52 items-center justify-center sm:order-2 sm:max-w-[520px] sm:px-2 lg:px-6">
            <div class="pointer-events-none absolute left-1/2 top-1/2 hidden size-[240px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/10 bg-[radial-gradient(circle,#d2f7a512,transparent_70%)] before:absolute before:inset-5 before:rounded-full before:border before:border-white/10 after:absolute after:-inset-5 after:rounded-full after:border after:border-dashed after:border-[#c5f29120] sm:block lg:size-[340px]" aria-hidden="true"></div>
            <img
              :src="STORE_LOGO_SRC"
              alt="La Salle Ozamiz 20 Years — Built by Years, Reshaping Futures"
              width="10314"
              height="6343"
              decoding="async"
              fetchpriority="high"
              class="relative -my-4 h-auto w-full object-contain drop-shadow-[0_8px_24px_#002d2250] sm:-my-6 lg:-my-8"
            />
          </div>
        </div>
        <div class="lg:w-9/12 mx-auto relative z-1 flex items-center gap-2.5 border-t border-[#ffffff1c] bg-[#00382c66] px-5 py-3.5 sm:gap-3 sm:px-10 sm:py-4 [&>svg]:text-[1.1rem] [&>svg]:text-[#d2f7a5] [&_strong]:block [&_strong]:text-[13px] [&_strong]:font-[650] sm:[&_strong]:text-sm [&_span]:mt-0.5 [&_span]:block [&_span]:text-xs [&_span]:leading-normal [&_span]:text-[#c4dbce] sm:[&_span]:text-[13px]">
          <StoreIcon name="location-dot" aria-hidden="true" />
          <div><strong>Pickup at the University Bookstore</strong><span>SJ Ground Floor · La Salle University Ozamiz</span></div>
          
        </div>
      </div>

    </div>
</template>