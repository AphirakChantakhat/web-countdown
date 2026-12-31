import { getActiveYearInfo } from '../core/YearHelper';

export interface DroneTextFormation {
  /** บรรทัดหลักที่โดรนแปรอักษร (รองรับภาษาอังกฤษและภาษาไทย แนะนำ 1-3 บรรทัด บรรทัดละ 12-22 ตัวอักษร) */
  lines: string[];
  /** บรรทัดรองด้านล่าง (ไม่บังคับ แนะนำ 25-42 ตัวอักษร) */
  subtitle?: string;
  /** จำนวนวินาทีที่ค้างข้อความนี้ก่อนแปรอักษรเป็นชุดถัดไป (ชุดสุดท้ายจะค้างตลอดไป) */
  holdSeconds: number;
  /** โทนสีแสง LED ของฝูงโดรน */
  palette: 'gold' | 'champagne' | 'celestial' | 'roseGold';
}

export interface ShowConfig {
  /** Duration of the main concert fireworks act before drones lift off (seconds) */
  fireworksActDuration: number;

  /** Duration of the drone launch/assembly flight from waterfront horizon into video matrix (seconds) */
  droneLaunchDuration: number;

  /** Optional local video playlist (falls back gracefully to built-in sky visual when not present) */
  videoPlaylist: string[];

  /** Optional background music file placed in public/media/bgm.mp3 (falls back to built-in romantic felt-piano & strings score) */
  bgmUrl: string;

  /** Mute bundled video audio track by default (user-uploaded videos have their own toggle checked by default) */
  muteVideoAudio: boolean;

  /** Whether to lower BGM volume during bundled video playback */
  duckMusicDuringVideo: boolean;

  /** Hybrid Drone Video clarity (0.0 = 100% pure LED dots, 0.36 = balanced semi-clear faces + 3D drone grid) */
  droneVideoClarity: number;

  /** Sky lantern settings (auto-dims during drone acts so drones stay dominant) */
  lanterns: {
    count: number;
    opacityCountdown: number;
    opacityFireworks: number;
    opacityDroneVideo: number;
    opacityDroneText: number;
    centerClearingFactor: number;
  };

  /** Default evergreen drone typography sequence (automatically populated with current celebration year) */
  droneTextFormations: DroneTextFormation[];
}

export function getDefaultDroneFormations(targetBeYear: number): DroneTextFormation[] {
  const yearStr = String(targetBeYear);
  return [
    {
      lines: ['HAPPY NEW YEAR', yearStr],
      holdSeconds: 9,
      palette: 'gold',
    },
    {
      lines: ['SAME SKY', 'ALWAYS TOGETHER'],
      subtitle: 'DISTANCE CANNOT FADE WHAT WE SHARE',
      holdSeconds: 9,
      palette: 'champagne',
    },
    {
      lines: ['THANK YOU FOR', 'EVERY MEMORY'],
      subtitle: 'HERE IS TO ANOTHER YEAR WITH YOU',
      holdSeconds: 9,
      palette: 'roseGold',
    },
    {
      lines: ['HAPPY NEW YEAR', yearStr],
      subtitle: 'ALWAYS YOURS — UNDER THE SAME SKY',
      holdSeconds: 99999,
      palette: 'gold',
    },
  ];
}

const initialYear = getActiveYearInfo('thailand');

export const SHOW_CONFIG: ShowConfig = {
  fireworksActDuration: 52,
  droneLaunchDuration: 6.5,

  videoPlaylist: ['./media/countdown-web.mp4'],
  bgmUrl: './media/bgm.mp3',
  muteVideoAudio: true,
  duckMusicDuringVideo: false,

  droneVideoClarity: 0.36,

  lanterns: {
    count: 420,
    opacityCountdown: 0.62,
    opacityFireworks: 0.42,
    opacityDroneVideo: 0.23,
    opacityDroneText: 0.25,
    centerClearingFactor: 0.20,
  },

  droneTextFormations: getDefaultDroneFormations(initialYear.targetBeYear),
};
