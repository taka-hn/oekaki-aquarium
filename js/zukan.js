import { FAVORITE_FOOD_TYPES, FOOD_INFO, getGrowthRank, pickFavoriteFoodById } from './aquarium.js';

const SIZE_SCALES = {
  small: 0.72,
  medium: 1.0,
  large: 1.38,
};

function scaleToSizeKey(scale) {
  if (typeof scale !== 'number') return 'medium';
  if (scale < 0.85) return 'small';
  if (scale > 1.2) return 'large';
  return 'medium';
}

function formatGrowthBadge(eatCount) {
  const n = Number(eatCount) || 0;
  const rank = getGrowthRank(n);
  if (rank >= 3) return `👑 きん (${n}かい)`;
  if (rank === 2) return `👑 ぎん (${n}かい)`;
  if (rank === 1) return `⭐ (${n}かい)`;
  return `🍽 ${n}かい`;
}

function formatDateJa(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

/**
 * 図鑑（コレクション一覧） ＆ 泳いでいる絵の長押しメニュー（名前・メモ・大きさ・向き・表示切替・削除）
 */
export class ZukanController {
  /**
   * @param {object} dom
   * @param {{ onSave: (record: object) => Promise<void>, onDelete: (id: string) => Promise<void>, getRecords: () => Array<object> }} callbacks
   */
  constructor(dom, callbacks) {
    this.dom = dom;
    this.callbacks = callbacks;

    this.activeRecord = null;
    this.editFacing = 'right';
    this.editSizeKey = 'medium';
    this.activePreviewUrl = null;
    this.zukanThumbUrls = [];

    this.bindEvents();
  }

  openZukan() {
    this.renderZukanGrid();
    this.dom.zukanModal.classList.remove('hidden');
  }

  closeZukan() {
    this.dom.zukanModal.classList.add('hidden');
    this.clearZukanUrls();
  }

  clearZukanUrls() {
    while (this.zukanThumbUrls.length > 0) {
      URL.revokeObjectURL(this.zukanThumbUrls.pop());
    }
  }

  renderZukanGrid() {
    this.clearZukanUrls();
    const records = this.callbacks.getRecords();
    const grid = this.dom.zukanGrid;
    grid.textContent = '';

    if (records.length === 0) {
      this.dom.zukanEmpty.classList.remove('hidden');
      if (this.dom.zukanProgress) {
        this.dom.zukanProgress.classList.add('hidden');
      }
      return;
    }

    this.dom.zukanEmpty.classList.add('hidden');

    const sorted = [...records].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    // すきなエサ発見数の集計表示
    if (this.dom.zukanProgress) {
      const discoveredCount = records.filter((r) => Boolean(r.favoriteDiscovered)).length;
      this.dom.zukanProgress.textContent = `⭐ すきなエサ はっけん：${discoveredCount} / ${records.length} ひき`;
      this.dom.zukanProgress.classList.remove('hidden');
    }

    for (const rec of sorted) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'zukan-card';
      if (rec.visibleInTank === false) {
        card.classList.add('zukan-card-resting');
      }

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'zukan-thumb-wrap';
      if (rec.imageBlob) {
        const img = document.createElement('img');
        const url = URL.createObjectURL(rec.imageBlob);
        this.zukanThumbUrls.push(url);
        img.src = url;
        img.alt = rec.name || '描いた生き物';
        img.className = 'zukan-thumb';
        thumbWrap.appendChild(img);
      }

      if (rec.visibleInTank === false) {
        const restBadge = document.createElement('span');
        restBadge.className = 'zukan-rest-badge';
        restBadge.textContent = 'おやすみ中';
        thumbWrap.appendChild(restBadge);
      }

      const nameEl = document.createElement('div');
      nameEl.className = 'zukan-name';
      nameEl.textContent = rec.name ? rec.name : 'なまえを つけてね';

      const favKey = FAVORITE_FOOD_TYPES.includes(rec.favoriteFood)
        ? rec.favoriteFood
        : pickFavoriteFoodById(rec.id);
      const favMeta = FOOD_INFO[favKey] || FOOD_INFO.normal;
      const favEl = document.createElement('div');
      favEl.className = rec.favoriteDiscovered ? 'zukan-fav zukan-fav-known' : 'zukan-fav';
      favEl.textContent = rec.favoriteDiscovered
        ? `${favMeta.icon} ${favMeta.short}すき`
        : '❓ すきなエサ ひみつ';

      const dateEl = document.createElement('div');
      dateEl.className = 'zukan-date';
      dateEl.textContent = `${formatGrowthBadge(rec.eatCount)} ・ ${formatDateJa(rec.createdAt)}`;

      card.appendChild(thumbWrap);
      card.appendChild(nameEl);
      card.appendChild(favEl);
      card.appendChild(dateEl);

      card.addEventListener('click', () => {
        this.openCreatureMenu(rec);
      });

      grid.appendChild(card);
    }
  }

  /**
   * 生き物メニュー（長押し・図鑑タップ共通）を開く
   * @param {object} record
   */
  openCreatureMenu(record) {
    if (!record) return;
    this.cleanupActiveUrl();
    this.activeRecord = record;
    this.editFacing = record.facing === 'left' ? 'left' : 'right';
    this.editSizeKey = scaleToSizeKey(record.swimProfile && record.swimProfile.scale);

    if (record.imageBlob) {
      this.activePreviewUrl = URL.createObjectURL(record.imageBlob);
      this.dom.menuImage.src = this.activePreviewUrl;
    }

    this.dom.menuDate.textContent = `${formatGrowthBadge(record.eatCount)} ・ ${formatDateJa(record.createdAt)}`;
    if (this.dom.menuFavoriteBox) {
      const favKey = FAVORITE_FOOD_TYPES.includes(record.favoriteFood)
        ? record.favoriteFood
        : pickFavoriteFoodById(record.id);
      const favMeta = FOOD_INFO[favKey] || FOOD_INFO.normal;
      if (record.favoriteDiscovered) {
        this.dom.menuFavoriteBox.textContent = `すきなエサ：${favMeta.icon} ${favMeta.label}`;
        this.dom.menuFavoriteBox.className = 'menu-fav-box menu-fav-known';
      } else {
        this.dom.menuFavoriteBox.textContent = `すきなエサ：❓ まだひみつ（ヒント：${favMeta.hint}）`;
        this.dom.menuFavoriteBox.className = 'menu-fav-box';
      }
    }
    this.dom.menuNameInput.value = record.name || '';
    this.dom.menuMemoInput.value = record.memo || '';
    this.dom.menuVisibleToggle.checked = record.visibleInTank !== false;
    this.updateMenuControlStates();

    this.dom.menuModal.classList.remove('hidden');
  }

  closeCreatureMenu() {
    this.dom.menuModal.classList.add('hidden');
    this.dom.menuImage.removeAttribute('src');
    this.cleanupActiveUrl();
    this.activeRecord = null;
  }

  cleanupActiveUrl() {
    if (this.activePreviewUrl) {
      URL.revokeObjectURL(this.activePreviewUrl);
      this.activePreviewUrl = null;
    }
  }

  updateMenuControlStates() {
    this.dom.menuFacingText.textContent = this.editFacing === 'right' ? 'みぎむき →' : '← ひだりむき';
    for (const btn of this.dom.menuSizeButtons) {
      btn.classList.toggle('tool-active', btn.dataset.size === this.editSizeKey);
    }
  }

  bindEvents() {
    this.dom.zukanCloseBtn.addEventListener('click', () => this.closeZukan());
    this.dom.zukanModal.addEventListener('click', (e) => {
      if (e.target === this.dom.zukanModal) this.closeZukan();
    });

    this.dom.menuCloseBtn.addEventListener('click', () => this.closeCreatureMenu());
    this.dom.menuModal.addEventListener('click', (e) => {
      if (e.target === this.dom.menuModal) this.closeCreatureMenu();
    });

    this.dom.menuFacingBtn.addEventListener('click', () => {
      this.editFacing = this.editFacing === 'right' ? 'left' : 'right';
      this.updateMenuControlStates();
    });

    for (const btn of this.dom.menuSizeButtons) {
      btn.addEventListener('click', () => {
        this.editSizeKey = btn.dataset.size || 'medium';
        this.updateMenuControlStates();
      });
    }

    this.dom.menuSaveBtn.addEventListener('click', async () => {
      if (!this.activeRecord) return;
      const updated = {
        ...this.activeRecord,
        name: this.dom.menuNameInput.value.trim(),
        memo: this.dom.menuMemoInput.value.trim(),
        facing: this.editFacing,
        visibleInTank: this.dom.menuVisibleToggle.checked,
        swimProfile: {
          ...(this.activeRecord.swimProfile || {}),
          scale: SIZE_SCALES[this.editSizeKey] || 1.0,
        },
      };

      await this.callbacks.onSave(updated);
      this.closeCreatureMenu();
      if (!this.dom.zukanModal.classList.contains('hidden')) {
        this.renderZukanGrid();
      }
    });

    this.dom.menuDeleteBtn.addEventListener('click', async () => {
      if (!this.activeRecord) return;
      const label = this.activeRecord.name ? `「${this.activeRecord.name}」` : 'この いきもの';
      const ok = window.confirm(`${label} を けしますか？（もとには もどせません）`);
      if (!ok) return;

      const id = this.activeRecord.id;
      await this.callbacks.onDelete(id);
      this.closeCreatureMenu();
      if (!this.dom.zukanModal.classList.contains('hidden')) {
        this.renderZukanGrid();
      }
    });
  }
}
