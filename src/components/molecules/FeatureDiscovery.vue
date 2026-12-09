<template>
  <Teleport to="body">
  <transition name="discovery-fade">
    <div v-if="currentDiscovery && targetRect" class="feature-discovery-container">
      <!-- Full screen overlay/backdrop -->
      <div class="feature-discovery-backdrop" @click="handleDismiss"></div>
      
      <!-- Spotlight effect on target element -->
      <div 
        v-if="targetRect" 
        class="feature-discovery-spotlight"
        :style="spotlightStyle"
      ></div>
      
      <!-- Discovery popup -->
      <div 
        v-if="targetRect"
        class="feature-discovery-popup"
        :style="popupStyle"
      >
        <div class="popup-content">
          <h5 class="popup-title">{{ currentDiscovery.title }}</h5>
          <p class="popup-description">{{ currentDiscovery.description }}</p>
          
          <div class="popup-actions">
            <button 
              class="btn-action discovery-btn dismiss-btn" 
              @click="handleDismiss"
            >
              {{ $t('discovery.dismissAll') }}
            </button>
            <button 
              class="btn-action discovery-btn next-btn" 
              @click="handleNext"
            >
              {{ $t(isLastDiscovery ? 'discovery.gotIt' : 'discovery.next') }}
            </button>
          </div>
          
          <div class="popup-progress" v-if="discoveryTotal > 1">
            <span class="progress-text">
              {{ $t('discovery.progress', { current: completedIds.length + 1, total: discoveryTotal }) }}
            </span>
          </div>
        </div>
      </div>
    </div>
  </transition>
  </Teleport>
</template>

<script>
export default {
  name: 'FeatureDiscovery',
  props: {
    discoveries: {
      type: Array,
      required: true,
      // Each discovery object should have:
      // - id: unique identifier and localStorage key
      // - targetSelector: CSS selector for the target element
      // - title: popup title
      // - description: popup description
      // - position: 'top', 'bottom', 'left', 'right' (preferred position relative to target)
    }
  },
  data() {
    return {
      completedIds: [],
      targetRect: null,
      windowWidth: window.innerWidth,
      windowHeight: window.innerHeight,
      popupOffset: 20, // Distance from target element
      updateRectInterval: null,
      measurementFrame: null
    };
  },
  computed: {
    discoveryQueue() {
      // Filter discoveries that haven't been shown yet
      return this.discoveries.filter(d => {
        if (this.completedIds.includes(d.id)) return false;
        try {
          return !localStorage.getItem(d.id);
        } catch {
          return false;
        }
      });
    },
    currentDiscovery() {
      return this.discoveryQueue[0] || null;
    },
    discoveryTotal() {
      return this.completedIds.length + this.discoveryQueue.length;
    },
    isLastDiscovery() {
      return this.discoveryQueue.length === 1;
    },
    spotlightStyle() {
      if (!this.targetRect) return {};
      
      const padding = 8; // Padding around the target element
      return {
        top: `${this.targetRect.top - padding}px`,
        left: `${this.targetRect.left - padding}px`,
        width: `${this.targetRect.width + padding * 2}px`,
        height: `${this.targetRect.height + padding * 2}px`,
      };
    },
    popupStyle() {
      if (!this.targetRect || !this.currentDiscovery) return {};
      
      const position = this.windowWidth <= 600
        ? (this.targetRect.top > this.windowHeight / 2 ? 'top' : 'bottom')
        : (this.currentDiscovery.position || 'bottom');
      const popupWidth = Math.min(320, this.windowWidth - 40);
      const popupMaxHeight = 300;
      
      let top = 0;
      let left = 0;
      
      // Calculate position based on preferred position and available space
      switch (position) {
        case 'bottom':
          top = this.targetRect.bottom + this.popupOffset;
          left = this.targetRect.left + this.targetRect.width / 2 - popupWidth / 2;
          
          // Adjust if popup goes off screen
          if (top + popupMaxHeight > this.windowHeight) {
            // Show above instead
            top = this.targetRect.top - popupMaxHeight - this.popupOffset;
          }
          break;
          
        case 'top':
          top = this.targetRect.top - popupMaxHeight - this.popupOffset;
          left = this.targetRect.left + this.targetRect.width / 2 - popupWidth / 2;
          
          // Adjust if popup goes off screen
          if (top < 0) {
            // Show below instead
            top = this.targetRect.bottom + this.popupOffset;
          }
          break;
          
        case 'right':
          top = this.targetRect.top + this.targetRect.height / 2 - popupMaxHeight / 2;
          left = this.targetRect.right + this.popupOffset;
          
          // Adjust if popup goes off screen
          if (left + popupWidth > this.windowWidth) {
            // Show on left instead
            left = this.targetRect.left - popupWidth - this.popupOffset;
          }
          break;
          
        case 'left':
          top = this.targetRect.top + this.targetRect.height / 2 - popupMaxHeight / 2;
          left = this.targetRect.left - popupWidth - this.popupOffset;
          
          // Adjust if popup goes off screen
          if (left < 0) {
            // Show on right instead
            left = this.targetRect.right + this.popupOffset;
          }
          break;
      }
      
      // Ensure popup stays within viewport bounds
      if (left < 10) left = 10;
      if (left + popupWidth > this.windowWidth - 10) {
        left = this.windowWidth - popupWidth - 10;
      }
      top = Math.max(10, Math.min(top, this.windowHeight - popupMaxHeight - 10));
      
      return {
        top: `${top}px`,
        left: `${left}px`,
        maxWidth: `${popupWidth}px`
      };
    }
  },
  methods: {
    updateTargetRect() {
      if (this.measurementFrame) {
        cancelAnimationFrame(this.measurementFrame);
      }

      if (!this.currentDiscovery) {
        this.targetRect = null;
        return;
      }

      // Wait for the current layout pass to finish before measuring. This is
      // important when fonts or workspace content change the target position.
      this.measurementFrame = requestAnimationFrame(() => {
        this.measurementFrame = requestAnimationFrame(() => {
          if (!this.currentDiscovery) {
            this.targetRect = null;
            this.measurementFrame = null;
            return;
          }

          const target = Array.from(document.querySelectorAll(this.currentDiscovery.targetSelector))
            .find(element => {
              const rect = element.getBoundingClientRect();
              if (!rect.width || !rect.height || rect.bottom <= 0 ||
                  rect.right <= 0 || rect.top >= window.innerHeight ||
                  rect.left >= window.innerWidth) return false;

              for (let node = element; node; node = node.parentElement) {
                const style = window.getComputedStyle(node);
                if (style.display === 'none' || style.visibility !== 'visible' ||
                    Number(style.opacity) === 0) return false;
              }
              return true;
            });
          if (target) {
            const rect = target.getBoundingClientRect();
            this.targetRect = {
              top: rect.top,
              left: rect.left,
              right: rect.right,
              bottom: rect.bottom,
              width: rect.width,
              height: rect.height
            };
          } else {
            this.targetRect = null;
          }
          this.measurementFrame = null;
        });
      });
    },
    handleNext() {
      if (!this.currentDiscovery) return;
      const { id } = this.currentDiscovery;
      const last = this.isLastDiscovery;
      this.markSeen(id);
      this.completedIds.push(id);
      this.targetRect = null;
      if (last) this.$emit('complete');
      else this.$nextTick(() => this.updateTargetRect());
    },
    markSeen(id) {
      try {
        localStorage.setItem(id, '1');
      } catch {
        // Keep the current queue usable even if storage becomes unavailable.
      }
    },
    handleDismiss() {
      // Mark all discoveries as seen
      this.discoveries.forEach(discovery => {
        this.markSeen(discovery.id);
      });
      
      this.$emit('dismiss');
    },
    handleResize() {
      this.windowWidth = window.innerWidth;
      this.windowHeight = window.innerHeight;
      this.updateTargetRect();
    },
    handleScroll() {
      this.updateTargetRect();
    },
    updateAfterFontsLoad() {
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => {
          if (this.currentDiscovery) {
            this.updateTargetRect();
          }
        });
      }
    }
  },
  mounted() {
    if (this.currentDiscovery) {
      this.updateTargetRect();
      this.updateAfterFontsLoad();
      
      // Update target rect periodically in case the element moves or appears
      // Using 250ms interval to balance responsiveness with CPU usage
      this.updateRectInterval = setInterval(() => {
        this.updateTargetRect();
      }, 250);
      
      // Update on window resize
      window.addEventListener('resize', this.handleResize);
      window.addEventListener('scroll', this.handleScroll, true);
    }
  },
  beforeUnmount() {
    if (this.updateRectInterval) {
      clearInterval(this.updateRectInterval);
    }
    if (this.measurementFrame) {
      cancelAnimationFrame(this.measurementFrame);
    }
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('scroll', this.handleScroll, true);
  },
  watch: {
    currentDiscovery() {
      this.targetRect = null;
      if (this.currentDiscovery) {
        this.updateTargetRect();
        this.updateAfterFontsLoad();
      }
    }
  }
};
</script>

<style scoped>
/* Full screen container */
.feature-discovery-container {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 9999;
  pointer-events: none;
}

/* Backdrop overlay - semi-transparent dark overlay */
.feature-discovery-backdrop {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: transparent;
  pointer-events: auto;
  cursor: pointer;
}

/* Spotlight effect - highlights the target element */
.feature-discovery-spotlight {
  position: fixed;
  border-radius: 8px;
  box-shadow: 
    0 0 0 4px rgba(255, 255, 255, 0.3),
    0 0 0 9999px rgba(0, 0, 0, 0.7);
  pointer-events: none;
  transition: opacity 0.3s ease;
  z-index: 10000;
}

/* Discovery popup */
.feature-discovery-popup {
  position: fixed;
  background: white;
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
  pointer-events: auto;
  z-index: 10001;
  animation: popupSlideIn 0.3s ease;
}

@keyframes popupSlideIn {
  from {
    opacity: 0;
    transform: scale(0.95) translateY(-10px);
  }
  to {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}

.popup-content {
  padding: 24px;
}

.popup-title {
  margin: 0 0 12px 0;
  font-size: 20px;
  font-weight: 600;
  color: #333;
}

.popup-description {
  margin: 0 0 20px 0;
  font-size: 14px;
  line-height: 1.5;
  color: #666;
}

.popup-actions {
  display: flex;
  gap: 12px;
  justify-content: flex-end;
  align-items: center;
}

.discovery-btn {
  font-size: 14px;
  text-transform: none;
  height: 36px;
  line-height: 36px;
}

.dismiss-btn {
  background: transparent;
  color: #666;
}

.dismiss-btn:hover {
  background-color: rgba(0, 0, 0, 0.05);
  color: #666 !important;
}

.next-btn {
  background-color: #1976d2;
}

.next-btn:hover {
  background-color: #1565c0;
  color: white !important;
}

.popup-progress {
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid #eee;
  text-align: center;
}

.progress-text {
  font-size: 12px;
  color: #999;
}

/* Fade transition for the entire discovery */
.discovery-fade-enter-active,
.discovery-fade-leave-active {
  transition: opacity 0.3s ease;
}

.discovery-fade-enter-from,
.discovery-fade-leave-to {
  opacity: 0;
}

/* Dark mode support */
@media (prefers-color-scheme: dark) {
  .feature-discovery-popup {
    background: #2c2c2c;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
  }
  
  .popup-title {
    color: #f0f0f0;
  }
  
  .popup-description {
    color: #b0b0b0;
  }
  
  .dismiss-btn {
    color: #b0b0b0;
  }
  
  .dismiss-btn:hover {
    background-color: rgba(255, 255, 255, 0.1);
  }
  
  .popup-progress {
    border-top-color: #444;
  }
  
  .progress-text {
    color: #888;
  }
}

/* Responsive design for small screens */
@media (max-width: 600px) {
  .feature-discovery-popup {
    position: fixed !important;
    max-width: calc(100vw - 40px) !important;
  }
  
  .popup-content {
    padding: 20px;
  }
  
  .popup-title {
    font-size: 18px;
  }
  
  .popup-description {
    font-size: 13px;
  }
}
</style>
