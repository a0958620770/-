export type CameraPresetId =
  | 'overview'
  | 'farmland'
  | 'market'
  | 'teaPavilion'
  | 'stable'
  | 'mine'
  | 'herbMountain'
  | 'inner'
  | 'chess'
  | 'lotusVat'
  | 'eastWing'
  | 'chuihua'
  | 'gate'
  | 'sentry'
  | 'enemyCamp'
  | 'enemyTanks'
  | 'ijaElite'
  | 'nanjing'
  | 'nanjingHq'
  | 'barracks'
  | 'guardBooth'
  | 'fieldMess'
  | 'whampoa'
  | 'navy'
  | 'airbase'
  | 'fieldHospital';

export interface CameraPreset {
  id: CameraPresetId;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

export const CAMERA_PRESETS: CameraPreset[] = [
  {
    id: 'overview',
    label: '全景鳥瞰',
    position: [27.5, 24.5, 45.5],
    target: [0.5, 1.0, 11.0],
  },
  {
    id: 'nanjing',
    label: '南京城防',
    position: [13.5, 13.8, -0.5],
    target: [-1.5, 6.8, -20.5],
  },
  {
    id: 'nanjingHq',
    label: '總司令部',
    position: [5.4, 6.2, -24.8],
    target: [-1.5, 2.5, -33.2],
  },
  {
    id: 'barracks',
    label: '士兵營房',
    position: [-1.5, 9.2, -33.8],
    target: [-1.5, 1.8, -47.5],
  },
  {
    id: 'guardBooth',
    label: '營區警衛亭',
    position: [1.8, 3.6, -29.2],
    target: [-5.7, 1.35, -39.6],
  },
  {
    id: 'fieldMess',
    label: '戰地伙房',
    position: [-7.2, 4.2, -26.4],
    target: [-13.4, 1.05, -34.4],
  },
  {
    id: 'whampoa',
    label: '黃埔軍校',
    position: [15.5, 7.2, -22.2],
    target: [11.3, 2.4, -34.0],
  },
  {
    id: 'navy',
    label: '城外海軍',
    position: [-19.5, 13.8, -6.5],
    target: [-39.5, 1.6, -29.5],
  },
  {
    id: 'airbase',
    label: '空軍基地',
    position: [44.0, 25.0, -40.5],
    target: [-1.5, 1.8, -74.5],
  },
  {
    id: 'farmland',
    label: '農田與護城河',
    position: [13.5, 9.2, 41.5],
    target: [1.5, 0.8, 28.5],
  },
  {
    id: 'market',
    label: '胡同市集',
    position: [3.8, 4.2, 26.8],
    target: [-2.0, 1.2, 19.6],
  },
  {
    id: 'teaPavilion',
    label: '流水茶亭',
    position: [15.4, 4.4, 28.2],
    target: [20.4, 1.4, 21.8],
  },
  {
    id: 'stable',
    label: '門外馬廄',
    position: [14.2, 5.4, 36.8],
    target: [20.6, 1.4, 29.2],
  },
  {
    id: 'mine',
    label: '山石礦場',
    position: [-8.2, 6.2, 34.8],
    target: [-17.2, 1.4, 27.4],
  },
  {
    id: 'herbMountain',
    label: '採藥青山',
    position: [11.2, 9.5, -13.5],
    target: [20.5, 2.8, -24.5],
  },
  {
    id: 'inner',
    label: '正房內院',
    position: [0.6, 4.2, 5.4],
    target: [0, 2.3, -11.5],
  },
  {
    id: 'chess',
    label: '院內棋局',
    position: [-1.4, 2.55, 5.4],
    target: [-4.2, 0.9, 2.6],
  },
  {
    id: 'lotusVat',
    label: '荷缸賞魚',
    position: [1.15, 2.35, -4.35],
    target: [2.45, 0.88, -6.2],
  },
  {
    id: 'eastWing',
    label: '東廂施工',
    position: [-2.2, 5.4, 5.6],
    target: [7.8, 3.2, -0.8],
  },
  {
    id: 'chuihua',
    label: '垂花門',
    position: [4.8, 3.4, 13.6],
    target: [0, 2.2, 8.5],
  },
  {
    id: 'gate',
    label: '廣亮宅門',
    position: [15.2, 3.8, 25.4],
    target: [8.8, 2.0, 15.0],
  },
  {
    id: 'sentry',
    label: '哨塔軍防',
    position: [9.8, 7.6, 33.8],
    target: [0.8, 2.6, 17.8],
  },
  {
    id: 'enemyCamp',
    label: '對岸小城',
    position: [14.8, 10.6, 23.5],
    target: [-1.5, 2.2, 46.5],
  },
  {
    id: 'enemyTanks',
    label: '敵坦克連',
    position: [18.5, 9.2, 22.8],
    target: [-1.6, 1.4, 37.5],
  },
  {
    id: 'fieldHospital',
    label: '城內醫院',
    position: [4.2, 5.8, -24.0],
    target: [12.25, 1.35, -26.8],
  },
  {
    id: 'ijaElite',
    label: '軸心聯軍',
    position: [15.5, 10.8, 21.5],
    target: [-1.5, 1.4, 38.5],
  },
];
