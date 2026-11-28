<script setup>
const breadcrumbItems = [
  { label: "Campus Pass Form", url: "/campus-pass" },
];
</script>

<template>
  <div class="min-h-screen flex flex-col bg-gray-50">
    <Header />
    <Breadcrumb :breadcrumbItems="breadcrumbItems" bannerTitle="Campus Pass" />
    <main class="flex-1">
      <CampusPassForm />
    </main>
    <Footer />
  </div>
</template>