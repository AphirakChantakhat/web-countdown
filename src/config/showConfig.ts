export interface DroneTextFormation {
  /** Lines rendered by the aerial drone swarm (uppercase English or Thai works cleanly) */
  lines: string[];
  /** Optional smaller subtitle line below */
  subtitle?: string;
  /** Duration in seconds to hold this formation before morphing to the next (last one holds indefinitely) */
  holdSeconds: number;
  /** Primary warm LED hue tint */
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
   * Ordered list of couple memory videos played back-to-back on the drone matrix.
   * Place your 2 uploaded files in: public/media/clip1.mp4 and public/media/clip2.mp4
   * If files are not present yet, a realistic built-in demo canvas stream is used automatically.
   */
  videoPlaylist: string[];

  /** Optional background music file placed in public/media/bgm.mp3 (falls back to built-in ambient synth) */
  bgmUrl: string;

  /** Whether to mute the video's own audio track (false = play video audio and duck BGM automatically) */
  muteVideoAudio: boolean;

  /**
   * Hybrid Drone Video clarity (0.0 = 100% pure LED dots, 0.34 = balanced semi-clear faces + 3D drone grid, 0.7 = clearer sky projection)
   */
  droneVideoClarity: number;

  /** Sky lantern settings (auto-dims during drone acts so drones stay dominant) */
  lanterns: {
    count: number;
    opacityCountdown: number;
    opacityFireworks: number;
    opacityDroneVideo: number;
    opacityDroneText: number;
    /** Extra attenuation right behind the central drone canvas (0 = completely hidden behind drones, 1 = no extra dim) */
    centerClearingFactor: number;
  };

  /**
   * Aerial Drone Typography sequence shown immediately after the final video clip finishes.
   * Customize these lines anytime to make them personal to you and your partner.
   */
  droneTextFormations: DroneTextFormation[];
}

export const SHOW_CONFIG: ShowConfig = {
  targetIsoTimestamp: '2027-01-01T00:00:00+07:00',
  fireworksActDuration: 52,
  droneLaunchDuration: 6.5,

  // วางไฟล์วิดีโอ 2 คลิปของคุณไว้ที่ public/media/clip1.mp4 และ public/media/clip2.mp4
  videoPlaylist: ['./media/clip1.mp4', './media/clip2.mp4'],

  // ถ้าอยากใส่เพลงประกอบเอง วางไฟล์ไว้ที่ public/media/bgm.mp3 (ถ้าไม่ใส่จะมีเสียงดนตรีบรรเลงในตัว)
  bgmUrl: './media/bgm.mp3',
  muteVideoAudio: false,

  // ความคมชัดกึ่งโฮโลแกรมของจอโดรน (เห็นจุดไฟโดรนชัดเจนและมองออกว่าเป็นหน้าใคร)
  droneVideoClarity: 0.34,

  // การตั้งค่าโคมลอยเต็มท้องฟ้า (ลด opacity อัตโนมัติตอนโดรนขึ้นเพื่อให้โดรนเด่นกว่า)
  lanterns: {
    count: 420,
    opacityCountdown: 0.62,
    opacityFireworks: 0.42,
    opacityDroneVideo: 0.24,
    opacityDroneText: 0.26,
    centerClearingFactor: 0.22,
  },

  // ข้อความแปรอักษรโดรนหลังวิดีโอจบ — สามารถปรับแก้ให้เป็นสไตล์ของคุณได้เลยครับ (ไม่ใช้อิโมจิ)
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
