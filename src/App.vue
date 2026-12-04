<template>
  <div class="fullscreen-container" :style="{ '--status-bar-height': `${statusBarHeight}px`, '--app-viewport-height': `${viewportHeight}px` }">
    <div class="navbar-fixed">
      <nav class="z-depth-0">
        <div class="nav-wrapper whitesmoke">
          <div class="nav-flex">
            <div class="nav-left">
              <!-- Desktop: logo -->
              <router-link to="/" class="nav-brand hide-on-med-and-down">
                <img src="./assets/pikacloud_note.svg" width="1010" height="250" loading="eager" decoding="async" fetchpriority="high" alt="Pika Note" />
              </router-link>
              <!-- Mobile: hamburger -->
              <button id="hamburger" class="nav-hamburger hide-on-large-only" :aria-label="$t('app.openMenu')" @click.prevent.stop="toggleDrawer">
                <span class="material-symbols-outlined">menu</span>
              </button>
            </div>
            <div id="navbar-search" class="nav-center">
            </div>
            <div class="nav-right">
              <ul class="nav-actions hide-on-med-and-down">
                <li>
                  <router-link to="/About" class="navlink" :aria-label="$t('app.about')">
                    <span class="material-symbols-outlined">info</span>
                  </router-link>
                </li>
                <li class="dropdown-container">
                  <a
                    id="app-drop-link"
                    class="navlink"
                    href="#"
                    :title="$t('app.apps')"
                    @click.prevent.stop="$refs.appMenuDropdown?.toggleMenu()"
                  >
                    <span class="material-symbols-outlined">apps</span>
                  </a>
                  <AppMenuDropdown ref="appMenuDropdown" />
                </li>
                <li v-if="this.$store.getters.loggedIn === false">
                  <form method="post" action="https://noteapi.lukas-bownik.net/Security/LocalLogin">
                    <button id="login" class="btn-flat navlink" :aria-label="$t('app.logIn')" style="height: inherit; border: none; background: none; cursor: pointer;">
                      <span class="material-symbols-outlined">exit_to_app</span>
                    </button>
                  </form>
                </li>
                <li v-if="this.$store.getters.loggedIn === true">
                  <form method="post" action="https://api-core.lukas-bownik.net/Identity/Gateway/Logout" @submit="clearNoteCache">
                    <button id="login" class="btn-flat navlink" :aria-label="$t('app.logOut')" style="height: inherit; border: none; background: none; cursor: pointer;">
                      <span class="material-symbols-outlined rotate">exit_to_app</span>
                    </button>
                  </form>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </nav>
    </div>
    <!-- Feature Discovery Component -->
    <FeatureDiscovery
      v-if="showFeatureDiscovery"
      :discoveries="featureDiscoveries"
      @complete="onDiscoveryComplete"
      @dismiss="onDiscoveryDismiss"
    />
    <div class="row whitesmoke">
      <router-view></router-view>
    </div>

    <StatusBar
      v-if="statsFooterVisible"
      ref="statusBar"
      :narrow="narrowLayout"
      @open-attachments="openAttachments"
    />
    <ToastContainer />
    <AppUpdatePrompt
      :update="availableUpdate"
      :unsaved="$store.state.editorHasUnsavedChanges"
      :saving="$store.getters.isSaving"
      @later="updateService.defer()"
      @update="applyAppUpdate"
    />
    <LoadingOverlay
      :visible="overlayVisible"
      :needs-login="showLoginPrompt"
      :message="overlayMessage"
      :error-message="$store.getters.loadingError"
      :login-url="loginUrl"
    />
  </div>
</template>

<script>
import AppMenuDropdown from '@/components/AppMenuDropdown';
import SecurityService from '@/services/securityService';
import MobileDetectService from './services/mobileDetectService';
import LoadingOverlay from './components/workspace/LoadingOverlay.vue';
import FeatureDiscovery from './components/molecules/FeatureDiscovery.vue';
import ToastContainer from './components/molecules/ToastContainer.vue';
import { clearAllNoteCache, clearStaleNoteCache } from '@/services/noteCacheService';
import AppUpdatePrompt from './components/workspace/AppUpdatePrompt.vue';
import { createAppUpdateService } from '@/services/appUpdateService';
import StatusBar from './components/workspace/StatusBar.vue';

export default {
  name: 'App',
  components: {
    AppMenuDropdown,
    LoadingOverlay,
    FeatureDiscovery,
    ToastContainer,
    AppUpdatePrompt,
    StatusBar
  },
  computed: {
    statsFooterVisible() {
      return this.$store.getters.loggedIn && (this.$store.getters.id !== '' || this.$store.getters.count > 0);
    },
    title: {
      get(){
        return this.$store.getters.name;
      },
      set(name){
        this.$store.commit({type: 'updateName', name: name})
      }
    },
    overlayLoading() {
      const waitingForData = this.isWaitingForData;
      return waitingForData && !this.$store.getters.loadingError;
    },
    isWaitingForData() {
      // Show overlay while authentication, buckets, or notes are loading.
      return this.$store.getters.authLoading || (this.$store.getters.loggedIn && (this.$store.getters.bucketsLoading || this.$store.getters.notesLoading));
    },
    showLoginPrompt() {
      return !this.overlayLoading && !this.$store.getters.loggedIn && !this.$store.getters.loadingError;
    },
    overlayVisible() {
      return this.overlayLoading || this.showLoginPrompt || !!this.$store.getters.loadingError;
    },
    overlayMessage() {
      if (this.overlayLoading) {
        return this.$t('app.loading');
      }
      return '';
    },
    workspaceLoaded() {
      // Workspace is loaded when we're logged in and not loading
      return this.$store.getters.loggedIn && 
             !this.$store.getters.authLoading && 
             !this.$store.getters.bucketsLoading && 
             !this.$store.getters.notesLoading &&
             !this.$store.getters.loadingError;
    },
    discoveryStateKey() {
      return [
        this.$route.path,
        this.$store.getters.id,
        this.$store.getters.editorTabs.length,
        this.statsFooterVisible,
        this.narrowLayout
      ].join('|');
    },
    showFeatureDiscovery() {
      // Show feature discovery when workspace is loaded and there are discoveries to show
      return this.workspaceLoaded && this.hasUnseenDiscoveries;
    },
    featureDiscoveries() {
      // Computed property to access component instance properties
      const discoveries = [
        {
          id: 'login_discovery',
          targetSelector: this.isTouchScreen ? '#hamburger' : '#login',
          title: this.$t('discovery.loginTitle'),
          description: this.isTouchScreen 
            ? this.$t('discovery.loginMobile')
            : this.$t('discovery.loginDesktop'),
          position: 'bottom'
        },
        {
          id: 'editor_discovery',
          targetSelector: '#create_floating_btn',
          title: this.$t('discovery.editorTitle'),
          description: this.$t('discovery.editorDescription'),
          position: 'left'
        }
      ];

      if (this.$store.getters.id && (this.$route.path === '/' || this.$route.path.startsWith('/editor'))) {
        discoveries.push({
          id: 'attachments_discovery',
          targetSelector: '#create_floating_btn',
          title: this.$t('discovery.attachmentsTitle'),
          description: this.$t('discovery.attachmentsDescription'),
          position: 'left'
        });
        discoveries.push({
          id: 'pdf_export_discovery',
          targetSelector: '#create_floating_btn',
          title: this.$t('discovery.pdfTitle'),
          description: this.$t('discovery.pdfDescription'),
          position: 'left'
        });
      }

      if (this.$store.getters.editorTabs.length > 0) {
        discoveries.push({
          id: 'tabs_discovery',
          targetSelector: '#editor-tabs-discovery',
          title: this.$t('discovery.tabsTitle'),
          description: this.$t('discovery.tabsDescription'),
          position: 'bottom'
        });
      }

      if (this.$route.path === '/editor' && !this.$store.getters.id) {
        discoveries.push({
          id: 'note_type_discovery',
          targetSelector: '#new-note-type-discovery',
          title: this.$t('discovery.noteTypeTitle'),
          description: this.$t('discovery.noteTypeDescription'),
          position: 'bottom'
        });
      }

      if (this.narrowLayout && this.statsFooterVisible &&
          (this.$route.path === '/' || this.$route.path.startsWith('/editor'))) {
        discoveries.push({
          id: 'status_bar_discovery',
          targetSelector: '#status-bar-toggle',
          title: this.$t('discovery.statusTitle'),
          description: this.$t('discovery.statusDescription'),
          position: 'top'
        });
      }

      return discoveries;
    }
  },
  methods: {
    applyAppUpdate() {
      if (this.$store.state.editorHasUnsavedChanges || this.$store.getters.isSaving) return;
      this.updateService.update();
    },
    async openAttachments() {
      this.$store.commit({ type: 'setAttachmentBladeOpen', open: true });
      if (!['index', 'editor', 'new-editor'].includes(this.$route.name)) {
        await this.$router.push({ name: 'editor', params: { id: this.$store.getters.id } });
      }
      await this.$nextTick();
      document.getElementById('note-attachments')?.scrollTo({ top: 0 });
    },
    observeStatusBar() {
      this.statusBarObserver?.disconnect();
      const footer = this.$refs.statusBar?.$el;
      this.statusBarHeight = footer?.getBoundingClientRect().height || 0;
      if (!footer || typeof ResizeObserver === 'undefined') return;
      this.statusBarObserver = new ResizeObserver(() => {
        this.statusBarHeight = footer.getBoundingClientRect().height;
      });
      this.statusBarObserver.observe(footer);
    },
    toggleDrawer() {
      this.$store.commit({type: 'setDrawerOpen', drawerOpen: !this.$store.getters.drawerOpen});
    },
    updateViewport() {
      this.viewportHeight = window.visualViewport?.height || window.innerHeight;
      this.narrowLayout = window.matchMedia('(max-width: 992px)').matches;
      this.$nextTick(() => this.observeStatusBar());
    },

    onDiscoveryComplete() {
      this.hasUnseenDiscoveries = false;
    },
    onDiscoveryDismiss() {
      this.hasUnseenDiscoveries = false;
    },
    checkForUnseenDiscoveries() {
      // Check if any discoveries haven't been seen
      this.hasUnseenDiscoveries = this.featureDiscoveries.some(d => {
        try {
          return !localStorage.getItem(d.id);
        } catch {
          return false;
        }
      });
    },
    clearNoteCache() {
      clearAllNoteCache();
    }
  },
  data(){
    return {
      statusBarHeight: 0,
      availableUpdate: null,
      updateService: null,
      statusBarObserver: null,
      viewportHeight: window.visualViewport?.height || window.innerHeight,
      narrowLayout: window.matchMedia('(max-width: 992px)').matches,
      isTouchScreen: MobileDetectService.isTouchScreen(),
      name: this.$store.getters.name,
      loginUrl: process.env.VUE_APP_LOGIN_URL || 'https://core.lukas-bownik.net/login',
      hasUnseenDiscoveries: false
    }
  },
  watch: {
    statsFooterVisible() {
      this.$nextTick(() => this.observeStatusBar());
    },
    workspaceLoaded(newVal) {
      // When workspace is loaded, check for unseen discoveries
      if (newVal) {
        this.$nextTick(() => {
          this.checkForUnseenDiscoveries();
        });
      }
    },
    discoveryStateKey() {
      if (this.workspaceLoaded) {
        this.$nextTick(() => {
          this.checkForUnseenDiscoveries();
        });
      }
    }
  },
  mounted: async function() {
    window.addEventListener('resize', this.updateViewport);
    window.visualViewport?.addEventListener('resize', this.updateViewport);
    await this.$router.isReady();
    this.updateService = createAppUpdateService({
      currentBuildId: process.env.VUE_APP_BUILD_ID,
      onUpdate: update => { this.availableUpdate = update; }
    });
    if (process.env.NODE_ENV === 'production') this.updateService.start();
    this.observeStatusBar();
    clearStaleNoteCache();
    // Check for unseen discoveries on mount
    this.checkForUnseenDiscoveries();
    
    const securityService = new SecurityService();
    this.$store.commit({type: 'setLoadingError', loadingError: ''});
    this.$store.commit({type: 'setAuthLoading', authLoading: true});
    try {
      const isLoggedIn = await securityService.validateLoggedInState();
      this.$store.commit({type: 'updateLoggedInState', loggedIn: isLoggedIn});
    } catch (error) {
      this.$store.commit({type: 'updateLoggedInState', loggedIn: false});
      this.$store.commit({type: 'setLoadingError', loadingError: ''});
    } finally {
      this.$store.commit({type: 'setAuthLoading', authLoading: false});
    }
  },
  beforeUnmount() {
    window.removeEventListener('resize', this.updateViewport);
    window.visualViewport?.removeEventListener('resize', this.updateViewport);
    this.updateService?.stop();
    this.statusBarObserver?.disconnect();
  }
}
</script>

<style>
/* Import order matters - base styles first, then framework, then custom */
@import './assets/normalize.css';
@import './assets/main.css';
@import './assets/beagle.css';
</style>

<style scoped>
.padding {
  padding-top: var(--spacing-xl);
}

.nav-title {
  color: var(--color-nav-text);
  margin: 0;
  padding: 0;
  line-height: 64px;
  font-size: var(--font-size-xl);
  font-weight: var(--font-weight-semibold);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Navbar icons */
nav .material-symbols-outlined {
  color: white !important;
}

/* Nav flexbox layout */
.nav-flex {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 480px) minmax(0, 1fr);
  gap: 24px;
  align-items: center;
  height: 64px;
  padding: 0 16px;
}

.nav-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.nav-brand {
  display: flex;
  align-items: center;
}

.nav-brand img {
  width: auto;
  height: 40px;
}

.nav-hamburger {
  background: none;
  border: none;
  color: var(--color-nav-text);
  cursor: pointer;
  padding: 12px 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-md);
  transition: background-color var(--transition-fast);
  min-width: 48px;
  min-height: 48px;
}

.nav-hamburger .material-symbols-outlined {
  font-size: 28px;
}

.nav-hamburger:hover {
  background-color: rgba(255, 255, 255, 0.15);
}

.nav-center {
  min-width: 0;
}

.nav-right {
  justify-self: end;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  position: relative;
}

.nav-actions {
  list-style: none;
  display: flex;
  align-items: center;
  margin: 0;
  padding: 0;
  gap: 4px;
}

.nav-actions li {
  display: flex;
  align-items: center;
}

.nav-actions li a,
.nav-actions li button {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px;
  border-radius: var(--radius-md);
}

.navlink {
  color: var(--color-nav-text) !important;
  transition: background-color var(--transition-fast);
}

.navlink:hover {
  background-color: rgba(255, 255, 255, 0.15) !important;
}

/* App dropdown positioning container */
.nav-actions li.dropdown-container {
  position: relative;
}

/* Responsive hide utilities */
.hide-on-med-and-down {
  display: flex;
}

.hide-on-large-only {
  display: flex;
}

@media (max-width: 992px) {
  .nav-flex {
    grid-template-columns: auto minmax(0, 1fr);
    gap: 8px;
    padding: 0 12px;
  }

  .nav-right {
    display: none;
  }

  .hide-on-med-and-down {
    display: none !important;
  }
}

@media (min-width: 993px) {
  .hide-on-large-only {
    display: none !important;
  }
}
</style>
