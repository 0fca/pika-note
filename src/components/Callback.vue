<template>
    <div class="card small havelock white-text" v-once>
    <div class="card-content white-text">
      <h2 class="card-title">{{ $t('auth.success') }}</h2>
      <small>{{ $t('auth.redirect') }}</small>
      <span class="card-action">
        <a href="https://note.lukas-bownik.net/">{{ $t('auth.fallback') }}</a>
      </span>
    </div>
  </div>
 </template>

<script>
export default {
    name:"Callback",
    mounted: function() {
      setTimeout(() => {
             this.$router.push({ path: "/"})
      }, 2000);
    }
}
</script>