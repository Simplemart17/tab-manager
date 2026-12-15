// app/services/dragdrop.js
import dataService from './data.js';

class DragDropService {
  constructor() {
    this.draggedItem = null;
    this.draggedItemType = null;
    this.sourceContainerId = null;
    this.dragFeedbackElement = null;

    // Live-reorder state: track whether the DOM has been mutated during the
    // current drag and whether a commit has happened, so we can restore the
    // view on cancel (drag released outside a valid target).
    this.domMutatedDuringDrag = false;
    this.dropCommitted = false;

    // Set by the page: false while the cards on screen are only some of a
    // collection's tabs (search results). A tab can then be moved to another
    // collection, but has no position among the ones not shown.
    this.canReorderTabs = () => true;
  }

  // Set up drag and drop for a tab element — source AND drop target. Tabs
  // can be dragged to reorder (within collection) or move (across
  // collections); siblings slide out of the way live during the drag.
  setupTabDragDrop(tabElement, tabId) {
    tabElement.setAttribute('draggable', 'true');

    tabElement.addEventListener('dragstart', (e) => {
      e.stopPropagation();
      // Read now: the card may have been dragged to another collection.
      this.handleTabDragStart(e, tabId, tabElement.dataset.collectionId);
    });

    tabElement.addEventListener('dragend', (e) => {
      this.handleDragEnd(e);
    });

    tabElement.addEventListener('dragover', (e) => {
      if (this.draggedItemType !== 'tab' || !this.canReorderTabs()) return;
      if (this.draggedItem === tabId) return; // don't react to self
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      this.liveReorderOverTab(e, tabElement);
    });

    tabElement.addEventListener('drop', async (e) => {
      // Not reordering: the collection around it takes the drop.
      if (this.draggedItemType !== 'tab' || !this.canReorderTabs()) return;
      e.preventDefault();
      e.stopPropagation(); // prevent collection-level drop from firing
      await this.commitTabDropFromDom();
    });
  }

  // Where cards sit next to each other: left half → before, right half →
  // after. In a single column: upper half → before, lower half → after.
  isDropBefore(e, tabElement) {
    const rect = tabElement.getBoundingClientRect();
    // offsetTop, not the rect: cards may be in the middle of an animation.
    const hasRowNeighbour = Array.from(tabElement.parentElement.children).some(
      (el) => el !== tabElement && el.offsetTop === tabElement.offsetTop
    );
    return hasRowNeighbour
      ? e.clientX < rect.left + rect.width / 2
      : e.clientY < rect.top + rect.height / 2;
  }

  /**
   * Live reorder during drag: re-parent the dragged node into the target
   * position immediately, then FLIP-animate every element whose bounding
   * box moved so the change reads as smooth sliding rather than a teleport.
   */
  liveReorderOverTab(e, tabElement) {
    const draggedNode = document.querySelector('.collection-tab-card.dragging');
    if (!draggedNode || draggedNode === tabElement) return;

    const targetContainer = tabElement.parentElement;
    const placeBefore = this.isDropBefore(e, tabElement);
    const referenceNode = placeBefore ? tabElement : tabElement.nextElementSibling;
    if (draggedNode === referenceNode) return; // already where it would land

    // Collect every card whose layout could shift: target container's cards,
    // the source container's cards (if different), and the dragged node itself.
    const sourceContainer = draggedNode.parentElement;
    const affected = new Set();
    targetContainer.querySelectorAll('.collection-tab-card').forEach((el) => affected.add(el));
    if (sourceContainer && sourceContainer !== targetContainer) {
      sourceContainer.querySelectorAll('.collection-tab-card').forEach((el) => affected.add(el));
    }
    affected.add(draggedNode);

    // FIRST: record each element's screen position pre-move.
    const firstRects = new Map();
    affected.forEach((el) => firstRects.set(el, el.getBoundingClientRect()));

    // MUTATE: insert at the target slot.
    targetContainer.insertBefore(draggedNode, referenceNode);
    this.domMutatedDuringDrag = true;

    // LAST + INVERT + PLAY: compute deltas and animate back to 0.
    affected.forEach((el) => {
      const first = firstRects.get(el);
      const last = el.getBoundingClientRect();
      const dx = first.left - last.left;
      const dy = first.top - last.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;

      el.style.transition = 'none';
      el.style.transform = `translate(${dx}px, ${dy}px)`;

      // Next frame: clear the offset with a transition to animate back.
      requestAnimationFrame(() => {
        el.style.transition = 'transform 220ms cubic-bezier(0.2, 0, 0, 1)';
        el.style.transform = '';
        el.addEventListener(
          'transitionend',
          () => { el.style.transition = ''; },
          { once: true }
        );
      });
    });
  }

  /**
   * Commit the drop based on the dragged card's final DOM position. The data
   * layer is brought in sync with the DOM. Reordering needs no re-render; a
   * move between collections gets one once the animation has played out,
   * for the tab counts and a collection that is now empty.
   */
  async commitTabDropFromDom() {
    const draggedNode = document.querySelector('.collection-tab-card.dragging');
    if (!draggedNode || !this.domMutatedDuringDrag) return;

    const tabId = draggedNode.dataset.tabId;
    const targetContainer = draggedNode.parentElement;
    const targetGroup = targetContainer && targetContainer.closest('.collection-group');
    if (!targetGroup) return;

    const targetCollectionId = targetGroup.dataset.collectionId;
    const sourceCollectionId = this.sourceContainerId;
    const siblings = Array.from(targetContainer.querySelectorAll('.collection-tab-card'));
    const newIndex = siblings.indexOf(draggedNode);

    // Before the first await: `dragend` follows the drop at once, and undoes
    // what it takes for a cancelled drag.
    this.dropCommitted = true;
    draggedNode.dataset.collectionId = targetCollectionId;

    try {
      if (sourceCollectionId === targetCollectionId) {
        await dataService.reorderTabInCollection(targetCollectionId, tabId, newIndex);
      } else {
        await dataService.moveTabBetweenCollections(
          sourceCollectionId,
          targetCollectionId,
          tabId,
          newIndex
        );
        setTimeout(() => this.dispatchDataChangeEvent(), 250);
      }
    } catch (err) {
      console.error('Error committing tab drop:', err);
      // Fall back to a reload to reconcile DOM with actual data.
      this.dispatchDataChangeEvent();
    }
  }

  // Set up drag and drop for a collection element (header only, not the whole group)
  setupCollectionDragDrop(collectionHeader, collectionElement, collectionId) {
    // Make only the header draggable
    collectionHeader.setAttribute('draggable', 'true');

    collectionHeader.addEventListener('dragstart', (e) => {
      // Only allow dragging from the header, not from action buttons
      if (e.target.closest('.collection-action-btn') ||
          e.target.closest('.collection-toggle-icon')) {
        e.preventDefault();
        return;
      }
      this.handleCollectionDragStart(e, collectionId);
    });

    collectionHeader.addEventListener('dragend', (e) => {
      this.handleDragEnd(e);
    });

    // Make the entire collection element a drop target for tabs, and the
    // thing other collections are reordered around
    collectionElement.addEventListener('dragover', (e) => {
      this.handleDragOver(e);
      this.liveReorderOverCollection(e, collectionElement);
    });

    collectionElement.addEventListener('dragenter', (e) => {
      this.handleDragEnter(e, collectionElement);
    });

    collectionElement.addEventListener('dragleave', (e) => {
      this.handleDragLeave(e, collectionElement);
    });

    collectionElement.addEventListener('drop', (e) => {
      this.handleCollectionDrop(e, collectionId);
    });
  }

  // While a collection is dragged over another one, move it above or below
  // that one right away, so the list shows where it will land.
  liveReorderOverCollection(e, collectionElement) {
    if (this.draggedItemType !== 'collection') return;
    const list = collectionElement.parentNode;
    if (!list) return;
    const dragged = Array.from(list.children).find(
      (el) => el.dataset && el.dataset.collectionId === this.draggedItem
    );
    if (!dragged || dragged === collectionElement) return;

    const rect = collectionElement.getBoundingClientRect();
    const before = e.clientY < rect.top + rect.height / 2;
    const reference = before ? collectionElement : collectionElement.nextSibling;
    if (reference === dragged || dragged.nextSibling === reference) return; // already there

    dragged.classList.add('reordering');
    list.insertBefore(dragged, reference);
    this.domMutatedDuringDrag = true;
  }

  // Store the order the collections are in on the page after a drag.
  async commitCollectionOrder(listElement) {
    if (this.draggedItemType !== 'collection' || !this.domMutatedDuringDrag) return;
    this.dropCommitted = true;
    const orderedIds = Array.from(listElement.children)
      .map((el) => el.dataset && el.dataset.collectionId)
      .filter(Boolean);
    try {
      await dataService.setCollectionOrder(orderedIds);
    } catch (error) {
      console.error('Error saving collection order:', error);
      this.dispatchDataChangeEvent();
    }
  }

  // Set up a space as a drop target for collections
  setupSpaceDropTarget(spaceElement, spaceId) {
    spaceElement.addEventListener('dragover', (e) => {
      this.handleDragOver(e);
    });

    spaceElement.addEventListener('dragenter', (e) => {
      this.handleDragEnter(e, spaceElement);
    });

    spaceElement.addEventListener('dragleave', (e) => {
      this.handleDragLeave(e, spaceElement);
    });

    spaceElement.addEventListener('drop', (e) => {
      this.handleSpaceDrop(e, spaceId);
    });
  }

  // Handle drag start for tabs
  handleTabDragStart(e, tabId, collectionId) {
    this.draggedItem = tabId;
    this.draggedItemType = 'tab';
    this.sourceContainerId = collectionId;
    this.domMutatedDuringDrag = false;
    this.dropCommitted = false;

    // Set the data for the drag operation
    try {
      const data = JSON.stringify({
        type: 'tab',
        id: tabId,
        sourceId: collectionId
      });

      // Set data in multiple formats to ensure compatibility
      e.dataTransfer.setData('application/json', data);
      e.dataTransfer.setData('text/plain', data);
    } catch (error) {
      console.error('Error setting drag data:', error);
    }

    e.dataTransfer.effectAllowed = 'move';

    // Add a class to the element being dragged
    e.target.classList.add('dragging');

    // Create a visual drag feedback
    this.createDragFeedback(e, 'tab');

    // Set a custom drag image if supported
    if (e.dataTransfer.setDragImage && this.dragFeedbackElement) {
      e.dataTransfer.setDragImage(this.dragFeedbackElement, 15, 15);
    }
  }

  // Handle drag start for collections
  handleCollectionDragStart(e, collectionId) {
    this.draggedItem = collectionId;
    this.draggedItemType = 'collection';
    this.domMutatedDuringDrag = false;
    this.dropCommitted = false;

    // Set the data for the drag operation
    try {
      const data = JSON.stringify({
        type: 'collection',
        id: collectionId
      });

      // Set data in multiple formats to ensure compatibility
      e.dataTransfer.setData('application/json', data);
      e.dataTransfer.setData('text/plain', data);
    } catch (error) {
      console.error('Error setting drag data:', error);
    }

    e.dataTransfer.effectAllowed = 'move';

    // Add a class to the element being dragged
    e.target.classList.add('dragging');

    // Create a visual drag feedback
    this.createDragFeedback(e, 'collection');

    // Set a custom drag image if supported
    if (e.dataTransfer.setDragImage && this.dragFeedbackElement) {
      e.dataTransfer.setDragImage(this.dragFeedbackElement, 20, 20);
    }
  }

  // Handle drag over
  handleDragOver(e) {
    // Prevent default to allow drop
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  }

  // Handle drag enter
  handleDragEnter(_, element) {
    element.classList.add('drag-over');

    // Add visual indication based on compatibility
    if (this.draggedItemType === 'tab') {
      element.classList.add('can-drop-tab');
    } else if (this.draggedItemType === 'collection') {
      element.classList.add('can-drop-collection');
    }
  }

  // Handle drag leave
  handleDragLeave(_, element) {
    element.classList.remove('drag-over');
    element.classList.remove('can-drop-tab');
    element.classList.remove('can-drop-collection');
  }

  // Handle drag end
  handleDragEnd(e) {
    e.target.classList.remove('dragging');
    document.querySelectorAll('.collection-group.reordering').forEach((el) => {
      el.classList.remove('reordering');
    });

    // Remove any drag feedback element
    if (this.dragFeedbackElement && this.dragFeedbackElement.parentNode) {
      document.body.removeChild(this.dragFeedbackElement);
      this.dragFeedbackElement = null;
    }

    // Remove any drag-over classes from all elements
    document.querySelectorAll('.drag-over, .can-drop-tab, .can-drop-collection').forEach(el => {
      el.classList.remove('drag-over');
      el.classList.remove('can-drop-tab');
      el.classList.remove('can-drop-collection');
    });

    // If we mutated the DOM live but the drop didn't commit (dragged outside
    // a valid target or cancelled), re-sync from data to undo the visual move.
    const undoMove = this.domMutatedDuringDrag && !this.dropCommitted;

    // Reset drag state
    this.draggedItem = null;
    this.draggedItemType = null;
    this.sourceContainerId = null;
    this.domMutatedDuringDrag = false;
    this.dropCommitted = false;

    if (undoMove) this.dispatchDataChangeEvent();
  }

  // Handle drop on a collection
  async handleCollectionDrop(e, targetCollectionId) {
    e.preventDefault();

    const dropEl = e.currentTarget;

    // Remove drag-over classes safely
    if (dropEl) {
      dropEl.classList.remove('drag-over');
      dropEl.classList.remove('can-drop-tab');
      dropEl.classList.remove('can-drop-collection');
    }

    try {
      // Try to get data from different formats
      let jsonData;
      try {
        jsonData = e.dataTransfer.getData('application/json');
      } catch (err) {
        // If application/json fails, try text/plain
        jsonData = e.dataTransfer.getData('text/plain');
      }

      // If we still don't have data, stop silently
      if (!jsonData) {
        return;
      }

      let data;
      try {
        data = JSON.parse(jsonData);
      } catch (_) {
        return;
      }

      if (data.type !== 'tab') return;

      // If the user hovered over the tab cards of this collection, live
      // reorder has already placed the dragged card where they dropped it.
      const draggedNode = document.querySelector('.collection-tab-card.dragging');
      if (this.domMutatedDuringDrag && draggedNode && dropEl.contains(draggedNode)) {
        this.showDropFeedback(dropEl, 'success');
        await this.commitTabDropFromDom();
        return;
      }

      // Dropped on an empty or collapsed collection, or on a header. (The card
      // may have slid into another collection on the way; that was only a
      // preview.) Add it at the end, unless it already belongs here.
      if (!data.sourceId || data.sourceId === targetCollectionId) return;
      this.dropCommitted = true;

      const sourceCollection = await dataService.getCollection(data.sourceId);
      const targetCollection = await dataService.getCollection(targetCollectionId);
      if (!sourceCollection || !targetCollection) throw new Error('The collection no longer exists');

      await dataService.moveTabBetweenCollections(data.sourceId, targetCollectionId, data.id);
      this.showDropFeedback(dropEl, 'success');
      this.dispatchDataChangeEvent();

      const notificationEvent = new CustomEvent('sim-tab-moved', {
        detail: {
          sourceCollection: sourceCollection?.name || 'Unknown collection',
          targetCollection: targetCollection?.name || 'Unknown collection'
        }
      });
      document.dispatchEvent(notificationEvent);
    } catch (error) {
      console.error('Error handling collection drop:', error);
      this.showDropFeedback(dropEl, 'error');
      this.dispatchDataChangeEvent(); // show things as they are stored
    }
  }

  // Handle drop on a space
  async handleSpaceDrop(e, targetSpaceId) {
    e.preventDefault();

    // Gone from the event once something has been awaited
    const dropEl = e.currentTarget;
    this.handleDragLeave(e, dropEl);

    try {
      // Try to get data from different formats
      let jsonData;
      try {
        jsonData = e.dataTransfer.getData('application/json');
      } catch (err) {
        // If application/json fails, try text/plain
        jsonData = e.dataTransfer.getData('text/plain');
      }

      // If we still don't have data, throw an error
      if (!jsonData) {
        throw new Error('No valid data found in drop event');
      }

      const data = JSON.parse(jsonData);

      if (data.type === 'collection') {
        // Add visual feedback for the drop
        this.showDropFeedback(dropEl, 'success');

        // Move collection to a different space
        // Its place in the old workspace's order means nothing in the new one.
        await dataService.updateCollection(data.id, { spaceId: targetSpaceId, position: undefined });

        // Trigger an event to notify that data has changed
        this.dispatchDataChangeEvent();
      }
    } catch (error) {
      console.error('Error handling space drop:', error);
      this.showDropFeedback(dropEl, 'error');
    }
  }

  // Dispatch a custom event when data changes due to drag and drop
  dispatchDataChangeEvent() {
    const event = new CustomEvent('sim-data-change');
    document.dispatchEvent(event);
  }

  /**
   * Create a visual feedback element for dragging
   * @param {DragEvent} e - The drag event
   * @param {string} type - The type of element being dragged ('tab' or 'collection')
   */
  createDragFeedback(e, type) {
    // Remove any existing feedback element
    if (this.dragFeedbackElement && this.dragFeedbackElement.parentNode) {
      document.body.removeChild(this.dragFeedbackElement);
    }

    // Create a new feedback element
    this.dragFeedbackElement = document.createElement('div');
    this.dragFeedbackElement.className = `drag-feedback drag-feedback-${type}`;

    // Add content based on type
    if (type === 'tab') {
      // Try to get title from either tab-title or collection-tab-title
      const title = e.target.querySelector('.tab-title')?.textContent ||
                   e.target.querySelector('.collection-tab-title')?.textContent || 'Tab';

      // Try to get favicon from either tab-favicon or collection-tab-favicon
      const favicon = e.target.querySelector('.tab-favicon')?.cloneNode(true) ||
                     e.target.querySelector('.collection-tab-favicon')?.cloneNode(true) || '';

      if (favicon) {
        this.dragFeedbackElement.appendChild(favicon);
      }

      const titleSpan = document.createElement('span');
      titleSpan.textContent = title.length > 20 ? title.substring(0, 20) + '...' : title;
      this.dragFeedbackElement.appendChild(titleSpan);
    } else if (type === 'collection') {
      const title = e.target.querySelector('.collection-name')?.textContent ||
                   e.target.querySelector('.collection-title')?.textContent || 'Collection';

      const icon = document.createElement('div');
      icon.className = 'collection-icon';
      this.dragFeedbackElement.appendChild(icon);

      const titleSpan = document.createElement('span');
      titleSpan.textContent = title.length > 15 ? title.substring(0, 15) + '...' : title;
      this.dragFeedbackElement.appendChild(titleSpan);
    }

    // Add to document but make it invisible
    this.dragFeedbackElement.style.position = 'absolute';
    this.dragFeedbackElement.style.top = '-1000px';
    this.dragFeedbackElement.style.left = '-1000px';
    document.body.appendChild(this.dragFeedbackElement);
  }

  /**
   * Show visual feedback after a drop operation
   * @param {HTMLElement} element - The element where the drop occurred
   * @param {string} status - The status of the drop ('success' or 'error')
   */
  showDropFeedback(element, status) {
    if (!element) return;
    // Add appropriate class
    element.classList.add(`drop-${status}`);

    // Remove class after animation completes
    setTimeout(() => {
      element.classList.remove(`drop-${status}`);
    }, 800);
  }
}

// Create and export a singleton instance
const dragDropService = new DragDropService();
export default dragDropService;
