<script setup>
const breadcrumbItems = [
  { label: "University Registrar", url: "/registrar" },
];
</script>
<template>
  <div class="bg-gray-50">
    <Header />
    <Breadcrumb :breadcrumbItems="breadcrumbItems" bannerTitle="University Registrar" />
    <div class="">
      <section
        aria-labelledby="appointment-notice-title"
        class="mx-auto mt-6 w-11/12 rounded-xl border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50 p-5 shadow-sm sm:p-6"
      >
        <div class="flex items-start gap-4">
          <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <i class="fa fa-calendar-times text-xl" aria-hidden="true"></i>
          </div>
          <div>
            <p class="text-xs font-bold uppercase tracking-wider text-amber-800">
              Registrar Advisory
            </p>
            <h2 id="appointment-notice-title" class="mt-1 text-lg font-bold text-gray-900 sm:text-xl">
              Temporary Pause in Document Request Appointments
            </h2>
            <p class="mt-2 text-sm leading-relaxed text-gray-700 sm:text-base">
              Please be advised that document request appointments will be paused from
              <strong class="font-semibold text-amber-900">
                <time datetime="2026-12-10">December 10, 2026</time> to
                <time datetime="2027-01-05">January 5, 2027</time>
              </strong>.
            </p>
            <p class="mt-2 text-sm text-gray-600">
              Kindly plan your requests accordingly. Thank you for your patience and understanding.
            </p>
          </div>
        </div>
      </section>
      <div class="mt-5 w-11/12 lg:flex mx-auto bg-white mb-5 shadow-md">
        <div class="w-full items-center lg:flex lg:my-10">
          <div class="mx-auto lg:mt-0 lg:flex lg:gap-10 py-2">
             <!-- href="https://docs.google.com/forms/d/e/1FAIpQLScKiPI6dmHSdvE6FDtP93QElwu_JOOl_GNyUVdL2c6x_HllYg/viewform" -->
            <a
              href="/registrar/heu/appointment"
              class="rounded-lg lg:py-2.5 p-2 lg:my-6 my-6 lg:w-80 w-10/12 justify-center mx-auto flex shadow-xl bg-white text-green-800 lg:text-sm text-xs font-bold lg:whitespace-nowrap"
            >
              <i
                class="fa fa-calendar-check mr-5 text-3xl"
                aria-hidden="true"
              ></i>
              <h1 class="my-auto whitespace-nowrap">Document Request Form</h1>
            </a>
          </div>
        </div>
      </div>
    </div>
    <Footer />
  </div>
</template>
