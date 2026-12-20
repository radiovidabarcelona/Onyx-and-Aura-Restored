import { StyleThemeId, ThemeMode } from '../types';

export interface StyleThemePreset {
  id: StyleThemeId;
  group: 'classic' | 'vibrant';
  polarity: ThemeMode;
  metaThemeColor: string;
  nameRu: string;
  nameEn: string;
  descRu: string;
  descEn: string;
  /** Preview swatch: [background, primary, accent] */
  swatches: [string, string, string];
  /** Optional raster ornament background image served from /assets/images/ */
  previewImage?: string;
}

export const STYLE_THEMES: StyleThemePreset[] = [
  {
    id: 'porcelain',
    group: 'classic',
    polarity: 'light',
    metaThemeColor: '#FAF9F7',
    nameRu: 'Светлая',
    nameEn: 'Porcelain',
    descRu: 'Тёплый фарфор и бронза',
    descEn: 'Warm porcelain & bronze',
    swatches: ['#faf9f7', '#1c1917', '#8c6d46'],
  },
  {
    id: 'graphite',
    group: 'classic',
    polarity: 'dark',
    metaThemeColor: '#111110',
    nameRu: 'Тёмная',
    nameEn: 'Graphite',
    descRu: 'Мягкий графит и шампань',
    descEn: 'Soft graphite & champagne',
    swatches: ['#111110', '#f5f3ef', '#c6a87c'],
  },
  {
    id: 'gaudi',
    group: 'vibrant',
    polarity: 'dark',
    metaThemeColor: '#0C1629',
    nameRu: 'Гауди',
    nameEn: 'Gaudí',
    descRu: 'Керамическая мозаика и золото',
    descEn: 'Trencadís mosaic & gold',
    swatches: ['#0c1629', '#f5b73b', '#22c3b8'],
    previewImage: '/assets/images/ornament_gaudi_mosaic.jpg',
  },
  {
    id: 'vangogh',
    group: 'vibrant',
    polarity: 'dark',
    metaThemeColor: '#0F1B3D',
    nameRu: 'Звёздная ночь',
    nameEn: 'Starry Night',
    descRu: 'Кобальт, вихри и золотой филигрань',
    descEn: 'Cobalt swirls & gold filigree',
    swatches: ['#0f1b3d', '#f4c95d', '#60a5fa'],
    previewImage: '/assets/images/ornament_vangogh_starry.jpg',
  },
  {
    id: 'emerald',
    group: 'vibrant',
    polarity: 'dark',
    metaThemeColor: '#091E1A',
    nameRu: 'Изумруд',
    nameEn: 'Emerald',
    descRu: 'Малахит, лотос и золотой дамаск',
    descEn: 'Malachite & gilded damask',
    swatches: ['#091e1a', '#e8b95c', '#34d399'],
    previewImage: '/assets/images/ornament_emerald_botanical.jpg',
  },
  {
    id: 'terracotta',
    group: 'vibrant',
    polarity: 'light',
    metaThemeColor: '#FFF6EC',
    nameRu: 'Барселона',
    nameEn: 'Barcelona',
    descRu: 'Плитка азулежу и терракота',
    descEn: 'Azulejo ceramic & terracotta',
    swatches: ['#fff6ec', '#c8553d', '#0e7c7b'],
    previewImage: '/assets/images/ornament_barcelona_azulejo.jpg',
  },
  {
    id: 'sakura',
    group: 'vibrant',
    polarity: 'light',
    metaThemeColor: '#FDF2F6',
    nameRu: 'Роза и пион',
    nameEn: 'Rose Atelier',
    descRu: 'Акварельные розы и золотой узор',
    descEn: 'Watercolor roses & gold damask',
    swatches: ['#fdf2f6', '#8e2a55', '#e04f87'],
    previewImage: '/assets/images/ornament_sakura_damask.jpg',
  },
];

export const STYLE_THEME_MAP: Record<StyleThemeId, StyleThemePreset> = STYLE_THEMES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<StyleThemeId, StyleThemePreset>
);

export function isStyleThemeId(value: string | null): value is StyleThemeId {
  return value !== null && value in STYLE_THEME_MAP;
}
