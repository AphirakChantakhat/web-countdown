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
  /** Target New Year timestamp in Thailand Time (UTC+7): 1 Jan 2027 00:00:00 = ปี พ.ศ. 2570 */
  targetIsoTimestamp: string;

  /** Duration of the main concert fireworks act before drones lift off (seconds) */
  fireworksActDuration: number;

  /** Duration of the drone launch/assembly flight from waterfront horizon into video matrix (seconds) */
  droneLaunchDuration: number;

  /**
   * Ordered list of couple memory videos played sequentially on the 5,400-drone matrix.
   * Uses the faststart web-optimized countdown-web.mp4 (12.9 MB) for instant mobile loading.
   */
  videoPlaylist: string[];

  /** Optional background music file placed in public/media/bgm.mp3 (falls back to built-in romantic felt-piano & strings score) */
  bgmUrl: string;

  /** Mute video audio track (true = keep romantic piano/strings score clean when video has no speech/music) */
  muteVideoAudio: boolean;

  /** Whether to lower BGM volume during video playback (set true if your video has voices or its own song) */
  duckMusicDuringVideo: boolean;

  /**
   * Hybrid Drone Video clarity (0.0 = 100% pure LED dots, 0.36 = balanced semi-clear faces + 3D drone grid, 0.7 = clearer sky projection)
   */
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

  /**
   * ข้อความแปรอักษรโดรนหลังวิดีโอจบ — เพิ่มได้ไม่จำกัดจำนวนชุด (Unlimited)!
   * แค่เพิ่ม Object ใหม่เข้าไปใน array ด้านล่าง ระบบจะแปรอักษรต่อกันทีละชุดพร้อมจุดพลุฉลองอัตโนมัติครับ
   */
  droneTextFormations: DroneTextFormation[];
}

export const SHOW_CONFIG: ShowConfig = {
  targetIsoTimestamp: '2027-01-01T00:00:00+07:00',
  fireworksActDuration: 52,
  droneLaunchDuration: 6.5,

  // วิดีโอความทรงจำเวอร์ชันเว็บ (faststart 12.9 MB โหลดไวบนมือถือ รองรับทุกเบราว์เซอร์)
  videoPlaylist: ['./media/countdown-web.mp4'],

  // ถ้าอยากใส่เพลงประกอบเอง วางไฟล์ไว้ที่ public/media/bgm.mp3 (ถ้าไม่ใส่จะใช้เพลงเปียโน-สตริงโรแมนติกในตัว)
  bgmUrl: './media/bgm.mp3',
  muteVideoAudio: true,
  duckMusicDuringVideo: false,

  // ความคมชัดกึ่งโฮโลแกรมของจอโดรนแนวตั้ง 5,400 ลำ (เห็นจุดไฟโดรนชัดเจนและมองเห็นใบหน้าชัด)
  droneVideoClarity: 0.36,

  // การตั้งค่าโคมลอยเต็มท้องฟ้า (ลด opacity อัตโนมัติตอนโดรนขึ้นเพื่อให้โดรนเด่นกว่า)
  lanterns: {
    count: 420,
    opacityCountdown: 0.62,
    opacityFireworks: 0.42,
    opacityDroneVideo: 0.23,
    opacityDroneText: 0.25,
    centerClearingFactor: 0.20,
  },

  // ข้อความแปรอักษรโดรนหลังวิดีโอจบ — เพิ่มกี่ประโยคก็ได้เลยครับ (รองรับทั้งอังกฤษและไทย ไม่ใช้อิโมจิ)
  droneTextFormations: [
    {
      lines: ['HAPPY NEW YEAR', '2570'],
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
      lines: ['HAPPY NEW YEAR', '2570'],
      subtitle: 'ALWAYS YOURS — UNDER THE SAME SKY',
      holdSeconds: 99999,
      palette: 'gold',
    },
  ],
};
