import type { PlayerAttributes, PlayingRole, TacticalRoleTag } from '../shared/types.ts';

export interface PlayerProfileCorrection {
  role: PlayingRole;
  battingStyle: string;
  bowlingStyle: string;
  age?: number;
  tacticalTags: TacticalRoleTag[];
  attributes: PlayerAttributes;
}

// Audited cricketer profile corrections for catalogue entries
export const PLAYER_PROFILE_CORRECTIONS: Record<string, PlayerProfileCorrection> = {
  "p_arshdeep": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler",
      "Swing Bowler"
    ],
    "attributes": {
      "powerHitting": 20,
      "anchoring": 16,
      "finishing": 20,
      "paceBowling": 91,
      "spinBowling": 5,
      "deathBowling": 93,
      "fielding": 78,
      "experience": 85,
      "consistency": 89,
      "recentForm": 93
    }
  },
  "p_bhuvneshwar": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "tacticalTags": [
      "Swing Bowler",
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 32,
      "anchoring": 28,
      "finishing": 30,
      "paceBowling": 86,
      "spinBowling": 5,
      "deathBowling": 86,
      "fielding": 80,
      "experience": 97,
      "consistency": 88,
      "recentForm": 82
    }
  },
  "p_miller": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Does not bowl",
    "tacticalTags": [
      "Finisher",
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 90,
      "anchoring": 78,
      "finishing": 95,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 89,
      "experience": 96,
      "consistency": 87,
      "recentForm": 83
    }
  },
  "p_hardik": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "tacticalTags": [
      "Finisher",
      "Middle Order",
      "Captaincy",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 93,
      "anchoring": 76,
      "finishing": 94,
      "paceBowling": 82,
      "spinBowling": 5,
      "deathBowling": 78,
      "fielding": 90,
      "experience": 94,
      "consistency": 85,
      "recentForm": 91
    }
  },
  "cat_017": {
    "role": "Spin Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm wrist spin",
    "age": 32,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 87,
      "deathBowling": 58,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "p_cummins": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler",
      "Captaincy"
    ],
    "attributes": {
      "powerHitting": 76,
      "anchoring": 52,
      "finishing": 78,
      "paceBowling": 91,
      "spinBowling": 5,
      "deathBowling": 86,
      "fielding": 86,
      "experience": 94,
      "consistency": 87,
      "recentForm": 89
    }
  },
  "p_salt": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "tacticalTags": [
      "Opener"
    ],
    "attributes": {
      "powerHitting": 95,
      "anchoring": 72,
      "finishing": 76,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 86,
      "experience": 84,
      "consistency": 84,
      "recentForm": 91
    }
  },
  "p_rashid": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "tacticalTags": [
      "Wrist Spin",
      "Finisher",
      "Captaincy"
    ],
    "attributes": {
      "powerHitting": 78,
      "anchoring": 45,
      "finishing": 82,
      "paceBowling": 5,
      "spinBowling": 97,
      "deathBowling": 85,
      "fielding": 91,
      "experience": 95,
      "consistency": 94,
      "recentForm": 91
    }
  },
  "p_varun": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "tacticalTags": [
      "Mystery Spin"
    ],
    "attributes": {
      "powerHitting": 12,
      "anchoring": 12,
      "finishing": 12,
      "paceBowling": 5,
      "spinBowling": 96,
      "deathBowling": 86,
      "fielding": 76,
      "experience": 86,
      "consistency": 92,
      "recentForm": 96
    }
  },
  "p_chahal": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "tacticalTags": [
      "Wrist Spin",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 12,
      "anchoring": 12,
      "finishing": 12,
      "paceBowling": 5,
      "spinBowling": 94,
      "deathBowling": 82,
      "fielding": 72,
      "experience": 97,
      "consistency": 91,
      "recentForm": 85
    }
  },
  "cat_044": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 26,
    "tacticalTags": [
      "Finisher",
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 46,
      "anchoring": 18,
      "finishing": 48,
      "paceBowling": 87,
      "spinBowling": 5,
      "deathBowling": 88,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "cat_045": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 30,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 84,
      "anchoring": 76,
      "finishing": 24,
      "paceBowling": 80,
      "spinBowling": 5,
      "deathBowling": 58,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "p_deepak_chahar": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "tacticalTags": [
      "Swing Bowler",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 52,
      "anchoring": 34,
      "finishing": 50,
      "paceBowling": 83,
      "spinBowling": 5,
      "deathBowling": 70,
      "fielding": 76,
      "experience": 88,
      "consistency": 80,
      "recentForm": 79
    }
  },
  "p_phillips": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "tacticalTags": [
      "Finisher",
      "Middle Order",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 90,
      "anchoring": 70,
      "finishing": 88,
      "paceBowling": 5,
      "spinBowling": 58,
      "deathBowling": 38,
      "fielding": 99,
      "experience": 85,
      "consistency": 79,
      "recentForm": 86
    }
  },
  "p_harshit": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "tacticalTags": [
      "Express Pace",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 40,
      "anchoring": 22,
      "finishing": 38,
      "paceBowling": 86,
      "spinBowling": 5,
      "deathBowling": 85,
      "fielding": 80,
      "experience": 72,
      "consistency": 82,
      "recentForm": 88
    }
  },
  "cat_051": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 35,
    "tacticalTags": [
      "Finisher",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 84,
      "anchoring": 76,
      "finishing": 90,
      "paceBowling": 80,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "p_krunal": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "tacticalTags": [
      "Finger Spin",
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 76,
      "anchoring": 76,
      "finishing": 78,
      "paceBowling": 5,
      "spinBowling": 84,
      "deathBowling": 72,
      "fielding": 86,
      "experience": 93,
      "consistency": 84,
      "recentForm": 82
    }
  },
  "p_pooran": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "tacticalTags": [
      "Middle Order",
      "Finisher",
      "Captaincy"
    ],
    "attributes": {
      "powerHitting": 97,
      "anchoring": 78,
      "finishing": 95,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 89,
      "experience": 89,
      "consistency": 87,
      "recentForm": 94
    }
  },
  "p_nitish_reddy": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "tacticalTags": [
      "Middle Order",
      "Finisher"
    ],
    "attributes": {
      "powerHitting": 86,
      "anchoring": 78,
      "finishing": 84,
      "paceBowling": 72,
      "spinBowling": 5,
      "deathBowling": 62,
      "fielding": 86,
      "experience": 68,
      "consistency": 81,
      "recentForm": 88
    }
  },
  "p_parag": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "tacticalTags": [
      "Middle Order",
      "Finisher",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 89,
      "anchoring": 80,
      "finishing": 86,
      "paceBowling": 5,
      "spinBowling": 48,
      "deathBowling": 5,
      "fielding": 90,
      "experience": 79,
      "consistency": 82,
      "recentForm": 87
    }
  },
  "p_curran": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler",
      "Middle Order",
      "Captaincy"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 82,
      "paceBowling": 84,
      "spinBowling": 5,
      "deathBowling": 84,
      "fielding": 86,
      "experience": 86,
      "consistency": 81,
      "recentForm": 82
    }
  },
  "p_rutherford": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "tacticalTags": [
      "Finisher",
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 90,
      "anchoring": 68,
      "finishing": 88,
      "paceBowling": 58,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 82,
      "experience": 79,
      "consistency": 77,
      "recentForm": 85
    }
  },
  "p_stubbs": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "tacticalTags": [
      "Middle Order",
      "Finisher"
    ],
    "attributes": {
      "powerHitting": 94,
      "anchoring": 76,
      "finishing": 93,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 90,
      "experience": 75,
      "consistency": 82,
      "recentForm": 89
    }
  },
  "cat_072": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 32,
    "tacticalTags": [
      "Finisher",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 84,
      "anchoring": 76,
      "finishing": 90,
      "paceBowling": 80,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "cat_074": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 26,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 87,
      "spinBowling": 5,
      "deathBowling": 88,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "cat_075": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 23,
    "tacticalTags": [
      "Middle Order",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 84,
      "anchoring": 76,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 80,
      "deathBowling": 38,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "cat_076": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 32,
    "tacticalTags": [
      "Finisher",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 84,
      "anchoring": 76,
      "finishing": 90,
      "paceBowling": 80,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "cat_077": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 24,
    "tacticalTags": [
      "Finisher",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 46,
      "anchoring": 18,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 87,
      "deathBowling": 54,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "cat_080": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 25,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 87,
      "spinBowling": 5,
      "deathBowling": 88,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "p_bishnoi": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 16,
      "anchoring": 14,
      "finishing": 16,
      "paceBowling": 5,
      "spinBowling": 88,
      "deathBowling": 74,
      "fielding": 92,
      "experience": 80,
      "consistency": 84,
      "recentForm": 86
    }
  },
  "cat_084": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 15,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 87,
      "anchoring": 84,
      "finishing": 79,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 86
    }
  },
  "cat_085": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 33,
    "tacticalTags": [
      "Finger Spin",
      "Powerplay Bowler",
      "Finisher"
    ],
    "attributes": {
      "powerHitting": 66,
      "anchoring": 56,
      "finishing": 70,
      "paceBowling": 5,
      "spinBowling": 87,
      "deathBowling": 58,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "cat_086": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 20,
    "tacticalTags": [
      "Mystery Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 79,
      "deathBowling": 58,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "p_ashutosh": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "tacticalTags": [
      "Finisher"
    ],
    "attributes": {
      "powerHitting": 90,
      "anchoring": 64,
      "finishing": 91,
      "paceBowling": 48,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 82,
      "experience": 62,
      "consistency": 77,
      "recentForm": 86
    }
  },
  "p_badoni": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "tacticalTags": [
      "Middle Order",
      "Finisher",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 82,
      "anchoring": 78,
      "finishing": 84,
      "paceBowling": 5,
      "spinBowling": 58,
      "deathBowling": 38,
      "fielding": 84,
      "experience": 74,
      "consistency": 80,
      "recentForm": 82
    }
  },
  "cat_089": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 19,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 71,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 86
    }
  },
  "cat_090": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 29,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 83,
      "spinBowling": 5,
      "deathBowling": 84,
      "fielding": 82,
      "experience": 76,
      "consistency": 78,
      "recentForm": 80
    }
  },
  "cat_091": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 22,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 71,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 76,
      "consistency": 74,
      "recentForm": 74
    }
  },
  "p_mukesh": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "tacticalTags": [
      "Death Bowler",
      "Swing Bowler"
    ],
    "attributes": {
      "powerHitting": 14,
      "anchoring": 12,
      "finishing": 14,
      "paceBowling": 82,
      "spinBowling": 5,
      "deathBowling": 86,
      "fielding": 74,
      "experience": 77,
      "consistency": 80,
      "recentForm": 82
    }
  },
  "cat_096": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 25,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 71,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 86
    }
  },
  "p_sai_kishore": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "tacticalTags": [
      "Finisher",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 46,
      "anchoring": 32,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 83,
      "deathBowling": 70,
      "fielding": 82,
      "experience": 72,
      "consistency": 83,
      "recentForm": 85
    }
  },
  "p_tewatia": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "tacticalTags": [
      "Finisher",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 88,
      "anchoring": 66,
      "finishing": 93,
      "paceBowling": 5,
      "spinBowling": 68,
      "deathBowling": 54,
      "fielding": 82,
      "experience": 88,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "p_rasikh": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "tacticalTags": [
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 20,
      "anchoring": 14,
      "finishing": 18,
      "paceBowling": 80,
      "spinBowling": 5,
      "deathBowling": 84,
      "fielding": 78,
      "experience": 64,
      "consistency": 77,
      "recentForm": 83
    }
  },
  "cat_100": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 34,
    "tacticalTags": [
      "Finisher",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 84,
      "anchoring": 76,
      "finishing": 90,
      "paceBowling": 5,
      "spinBowling": 80,
      "deathBowling": 54,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "cat_103": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 23,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 87,
      "spinBowling": 5,
      "deathBowling": 88,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "cat_105": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 28,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 71,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 76,
      "consistency": 74,
      "recentForm": 86
    }
  },
  "cat_106": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 23,
    "tacticalTags": [
      "Middle Order",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 84,
      "anchoring": 76,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 80,
      "deathBowling": 38,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "cat_107": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 28,
    "tacticalTags": [
      "Finisher",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 80,
      "anchoring": 72,
      "finishing": 86,
      "paceBowling": 5,
      "spinBowling": 48,
      "deathBowling": 5,
      "fielding": 82,
      "experience": 84,
      "consistency": 78,
      "recentForm": 81
    }
  },
  "cat_108": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 25,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 83,
      "spinBowling": 5,
      "deathBowling": 84,
      "fielding": 82,
      "experience": 84,
      "consistency": 78,
      "recentForm": 81
    }
  },
  "cat_109": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 24,
    "tacticalTags": [
      "Finisher",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 46,
      "anchoring": 18,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 79,
      "deathBowling": 54,
      "fielding": 78,
      "experience": 62,
      "consistency": 74,
      "recentForm": 74
    }
  },
  "cat_110": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 32,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 87,
      "spinBowling": 5,
      "deathBowling": 88,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "cat_111": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 36,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 76,
      "anchoring": 68,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 72,
      "deathBowling": 58,
      "fielding": 78,
      "experience": 62,
      "consistency": 74,
      "recentForm": 75
    }
  },
  "cat_113": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 37,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 71,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 78,
      "experience": 62,
      "consistency": 74,
      "recentForm": 75
    }
  },
  "p_pathirana": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "tacticalTags": [
      "Death Bowler",
      "Express Pace"
    ],
    "attributes": {
      "powerHitting": 14,
      "anchoring": 12,
      "finishing": 14,
      "paceBowling": 90,
      "spinBowling": 5,
      "deathBowling": 96,
      "fielding": 76,
      "experience": 74,
      "consistency": 85,
      "recentForm": 87
    }
  },
  "p_sandeep": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "tacticalTags": [
      "Swing Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 16,
      "anchoring": 14,
      "finishing": 16,
      "paceBowling": 83,
      "spinBowling": 5,
      "deathBowling": 88,
      "fielding": 76,
      "experience": 93,
      "consistency": 88,
      "recentForm": 85
    }
  },
  "cat_118": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 29,
    "tacticalTags": [
      "Finisher"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 82,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 75
    }
  },
  "cat_119": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 31,
    "tacticalTags": [
      "Finisher"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 82,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 78,
      "experience": 62,
      "consistency": 74,
      "recentForm": 75
    }
  },
  "cat_120": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 33,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 87,
      "anchoring": 84,
      "finishing": 79,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "p_shardul": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler",
      "Finisher"
    ],
    "attributes": {
      "powerHitting": 66,
      "anchoring": 48,
      "finishing": 70,
      "paceBowling": 81,
      "spinBowling": 5,
      "deathBowling": 78,
      "fielding": 82,
      "experience": 90,
      "consistency": 77,
      "recentForm": 80
    }
  },
  "cat_122": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 23,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 76,
      "anchoring": 68,
      "finishing": 64,
      "paceBowling": 72,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 78,
      "experience": 62,
      "consistency": 74,
      "recentForm": 74
    }
  },
  "cat_123": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 32,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 83,
      "anchoring": 80,
      "finishing": 75,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 84,
      "consistency": 78,
      "recentForm": 81
    }
  },
  "p_deshpande": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 18,
      "anchoring": 14,
      "finishing": 16,
      "paceBowling": 80,
      "spinBowling": 5,
      "deathBowling": 79,
      "fielding": 76,
      "experience": 76,
      "consistency": 77,
      "recentForm": 81
    }
  },
  "cat_125": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 27,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 71,
      "fielding": 78,
      "experience": 62,
      "consistency": 74,
      "recentForm": 75
    }
  },
  "p_yash_dayal": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler",
      "Swing Bowler"
    ],
    "attributes": {
      "powerHitting": 14,
      "anchoring": 12,
      "finishing": 14,
      "paceBowling": 82,
      "spinBowling": 5,
      "deathBowling": 84,
      "fielding": 76,
      "experience": 74,
      "consistency": 80,
      "recentForm": 84
    }
  },
  "cat_127": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 27,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 71,
      "fielding": 78,
      "experience": 62,
      "consistency": 74,
      "recentForm": 74
    }
  },
  "p_samad": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "tacticalTags": [
      "Finisher",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 89,
      "anchoring": 60,
      "finishing": 87,
      "paceBowling": 5,
      "spinBowling": 30,
      "deathBowling": 5,
      "fielding": 86,
      "experience": 74,
      "consistency": 73,
      "recentForm": 81
    }
  },
  "cat_129": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 29,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_131": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 30,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_132": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 24,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "p_raghuvanshi": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "tacticalTags": [
      "Top Order",
      "Opener"
    ],
    "attributes": {
      "powerHitting": 82,
      "anchoring": 80,
      "finishing": 72,
      "paceBowling": 5,
      "spinBowling": 18,
      "deathBowling": 5,
      "fielding": 84,
      "experience": 58,
      "consistency": 78,
      "recentForm": 84
    }
  },
  "cat_134": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 24,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "p_ankul": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "tacticalTags": [
      "Middle Order",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 66,
      "anchoring": 60,
      "finishing": 65,
      "paceBowling": 5,
      "spinBowling": 75,
      "deathBowling": 58,
      "fielding": 92,
      "experience": 68,
      "consistency": 77,
      "recentForm": 78
    }
  },
  "cat_137": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 27,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_138": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 21,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_139": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 24,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_140": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 25,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_141": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 26,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_142": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 27,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 86
    }
  },
  "cat_143": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 28,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "p_brar": {
    "role": "Spin Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "tacticalTags": [
      "Finger Spin",
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 58,
      "anchoring": 48,
      "finishing": 62,
      "paceBowling": 5,
      "spinBowling": 80,
      "deathBowling": 65,
      "fielding": 82,
      "experience": 76,
      "consistency": 81,
      "recentForm": 81
    }
  },
  "cat_145": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 30,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_146": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 20,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_147": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 26,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_148": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 28,
    "tacticalTags": [
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_149": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 23,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 64,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_150": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 29,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_151": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm medium",
    "age": 28,
    "tacticalTags": [
      "Finisher",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 46,
      "anchoring": 18,
      "finishing": 48,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "p_mohsin": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 18,
      "anchoring": 14,
      "finishing": 18,
      "paceBowling": 83,
      "spinBowling": 5,
      "deathBowling": 84,
      "fielding": 74,
      "experience": 72,
      "consistency": 81,
      "recentForm": 81
    }
  },
  "cat_153": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 30,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_154": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 22,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_155": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 21,
    "tacticalTags": [
      "Middle Order",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 86
    }
  },
  "cat_156": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 22,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_157": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 27,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_158": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 33,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_159": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 24,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_160": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 29,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_161": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 19,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_162": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 22,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_163": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 24,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "p_rizvi": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "tacticalTags": [
      "Finisher",
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 85,
      "anchoring": 64,
      "finishing": 82,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 56,
      "consistency": 72,
      "recentForm": 79
    }
  },
  "cat_165": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm wrist spin",
    "age": 24,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_166": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 33,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_167": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 32,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_168": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 23,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "p_swapnil": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "tacticalTags": [
      "Finger Spin",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 58,
      "anchoring": 52,
      "finishing": 60,
      "paceBowling": 5,
      "spinBowling": 76,
      "deathBowling": 60,
      "fielding": 78,
      "experience": 76,
      "consistency": 78,
      "recentForm": 79
    }
  },
  "cat_170": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 25,
    "tacticalTags": [
      "Middle Order",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 64,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_172": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm wrist spin",
    "age": 25,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_173": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 22,
    "tacticalTags": [
      "Middle Order",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 86
    }
  },
  "cat_174": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 33,
    "tacticalTags": [
      "Finisher"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 77,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "p_vyshak": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "tacticalTags": [
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 18,
      "anchoring": 14,
      "finishing": 18,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 82,
      "fielding": 78,
      "experience": 68,
      "consistency": 77,
      "recentForm": 80
    }
  },
  "cat_176": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 29,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_177": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 27,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_178": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 32,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 87,
      "anchoring": 84,
      "finishing": 79,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 80
    }
  },
  "cat_179": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 24,
    "tacticalTags": [
      "Top Order",
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 87,
      "anchoring": 84,
      "finishing": 79,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "p_conway": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm medium",
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 80,
      "anchoring": 91,
      "finishing": 74,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 86,
      "experience": 85,
      "consistency": 89,
      "recentForm": 80
    }
  },
  "cat_181": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 27,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 87,
      "anchoring": 84,
      "finishing": 79,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "cat_183": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 35,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 71,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 78,
      "experience": 62,
      "consistency": 74,
      "recentForm": 75
    }
  },
  "cat_184": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 28,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 71,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_185": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 27,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 71,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 75
    }
  },
  "p_powell": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "tacticalTags": [
      "Finisher",
      "Middle Order",
      "Part-time Bowl"
    ],
    "attributes": {
      "powerHitting": 93,
      "anchoring": 62,
      "finishing": 89,
      "paceBowling": 32,
      "spinBowling": 5,
      "deathBowling": 22,
      "fielding": 88,
      "experience": 84,
      "consistency": 74,
      "recentForm": 80
    }
  },
  "p_omarzai": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "tacticalTags": [
      "Swing Bowler",
      "Powerplay Bowler",
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 80,
      "anchoring": 72,
      "finishing": 78,
      "paceBowling": 82,
      "spinBowling": 5,
      "deathBowling": 74,
      "fielding": 84,
      "experience": 80,
      "consistency": 82,
      "recentForm": 88
    }
  },
  "cat_189": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 32,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 84,
      "anchoring": 76,
      "finishing": 24,
      "paceBowling": 80,
      "spinBowling": 5,
      "deathBowling": 58,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "cat_190": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 35,
    "tacticalTags": [
      "Finisher"
    ],
    "attributes": {
      "powerHitting": 84,
      "anchoring": 76,
      "finishing": 90,
      "paceBowling": 80,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "cat_191": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 31,
    "tacticalTags": [
      "Middle Order",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 76,
      "anchoring": 68,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 72,
      "deathBowling": 38,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 75
    }
  },
  "cat_192": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 26,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 76,
      "anchoring": 68,
      "finishing": 64,
      "paceBowling": 72,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_193": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 28,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 84,
      "anchoring": 76,
      "finishing": 48,
      "paceBowling": 80,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 80
    }
  },
  "cat_194": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 26,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 76,
      "anchoring": 68,
      "finishing": 48,
      "paceBowling": 72,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_195": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 36,
    "tacticalTags": [
      "Finisher",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 84,
      "anchoring": 76,
      "finishing": 90,
      "paceBowling": 5,
      "spinBowling": 80,
      "deathBowling": 54,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "cat_196": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 35,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 84,
      "anchoring": 76,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 80,
      "deathBowling": 38,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "cat_197": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 25,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 80,
      "anchoring": 72,
      "finishing": 64,
      "paceBowling": 76,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 82,
      "experience": 76,
      "consistency": 78,
      "recentForm": 76
    }
  },
  "p_hasaranga": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "tacticalTags": [
      "Wrist Spin",
      "Finisher"
    ],
    "attributes": {
      "powerHitting": 68,
      "anchoring": 48,
      "finishing": 72,
      "paceBowling": 5,
      "spinBowling": 89,
      "deathBowling": 78,
      "fielding": 84,
      "experience": 83,
      "consistency": 82,
      "recentForm": 84
    }
  },
  "cat_200": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 33,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 71,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_201": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 32,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 71,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_202": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 26,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 87,
      "anchoring": 84,
      "finishing": 79,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 84,
      "consistency": 82,
      "recentForm": 80
    }
  },
  "p_bairstow": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "tacticalTags": [
      "Opener"
    ],
    "attributes": {
      "powerHitting": 91,
      "anchoring": 78,
      "finishing": 76,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 82,
      "experience": 90,
      "consistency": 82,
      "recentForm": 79
    }
  },
  "cat_204": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 26,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 87,
      "anchoring": 84,
      "finishing": 79,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "cat_205": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 31,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 87,
      "anchoring": 84,
      "finishing": 79,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "cat_206": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 36,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 83,
      "anchoring": 80,
      "finishing": 75,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 76,
      "consistency": 78,
      "recentForm": 76
    }
  },
  "cat_207": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 20,
    "tacticalTags": [
      "Finisher"
    ],
    "attributes": {
      "powerHitting": 83,
      "anchoring": 80,
      "finishing": 86,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 84,
      "consistency": 78,
      "recentForm": 81
    }
  },
  "cat_209": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 28,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 87,
      "anchoring": 84,
      "finishing": 79,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "cat_211": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 26,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 83,
      "spinBowling": 5,
      "deathBowling": 84,
      "fielding": 82,
      "experience": 76,
      "consistency": 78,
      "recentForm": 81
    }
  },
  "cat_214": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 30,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 87,
      "spinBowling": 5,
      "deathBowling": 88,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "cat_215": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 35,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 87,
      "spinBowling": 5,
      "deathBowling": 88,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "cat_216": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 27,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 87,
      "spinBowling": 5,
      "deathBowling": 88,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "cat_217": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 28,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 75
    }
  },
  "cat_218": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast",
    "age": 31,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 83,
      "spinBowling": 5,
      "deathBowling": 84,
      "fielding": 82,
      "experience": 84,
      "consistency": 78,
      "recentForm": 85
    }
  },
  "p_natarajan": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "tacticalTags": [
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 14,
      "anchoring": 12,
      "finishing": 14,
      "paceBowling": 83,
      "spinBowling": 5,
      "deathBowling": 89,
      "fielding": 74,
      "experience": 84,
      "consistency": 83,
      "recentForm": 82
    }
  },
  "cat_220": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 28,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 87,
      "spinBowling": 5,
      "deathBowling": 88,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "p_theekshana": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "tacticalTags": [
      "Mystery Spin",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 16,
      "anchoring": 14,
      "finishing": 14,
      "paceBowling": 5,
      "spinBowling": 84,
      "deathBowling": 78,
      "fielding": 76,
      "experience": 78,
      "consistency": 82,
      "recentForm": 82
    }
  },
  "cat_222": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm wrist spin",
    "age": 25,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 83,
      "deathBowling": 58,
      "fielding": 82,
      "experience": 76,
      "consistency": 78,
      "recentForm": 76
    }
  },
  "cat_223": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 25,
    "tacticalTags": [
      "Mystery Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 87,
      "deathBowling": 58,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "cat_224": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 26,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 79,
      "deathBowling": 58,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_226": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 25,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 79,
      "deathBowling": 58,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_227": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 23,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_228": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 32,
    "tacticalTags": [
      "Finisher"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 77,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_229": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 25,
    "tacticalTags": [
      "Middle Order",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 64,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_230": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 28,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_231": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 31,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 78
    }
  },
  "cat_232": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 23,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_233": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 26,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_234": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 22,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_235": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 24,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_236": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 21,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_237": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 26,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_238": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 27,
    "tacticalTags": [
      "Finisher",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 76,
      "anchoring": 68,
      "finishing": 82,
      "paceBowling": 5,
      "spinBowling": 72,
      "deathBowling": 38,
      "fielding": 78,
      "experience": 62,
      "consistency": 74,
      "recentForm": 74
    }
  },
  "cat_239": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 21,
    "tacticalTags": [
      "Middle Order",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_240": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 24,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_241": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 30,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_242": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 28,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_243": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 35,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_244": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 30,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_245": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 24,
    "tacticalTags": [
      "Finisher"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 77,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_246": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 26,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_247": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 20,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_248": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 24,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_249": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 25,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_250": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 23,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_251": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 33,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_252": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 21,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_253": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 21,
    "tacticalTags": [
      "Finisher",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 46,
      "anchoring": 18,
      "finishing": 48,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_254": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 28,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_255": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 25,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_256": {
    "role": "Spin Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 39,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 79,
      "deathBowling": 58,
      "fielding": 78,
      "experience": 62,
      "consistency": 74,
      "recentForm": 74
    }
  },
  "cat_257": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm wrist spin",
    "age": 28,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_258": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 26,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_259": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 31,
    "tacticalTags": [
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_260": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 19,
    "tacticalTags": [
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 76
    }
  },
  "cat_261": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 20,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_262": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 23,
    "tacticalTags": [
      "Top Order",
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 71,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_263": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 35,
    "tacticalTags": [
      "Top Order",
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 71,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 75
    }
  },
  "cat_264": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 28,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 71,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 81
    }
  },
  "cat_266": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 37,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 83,
      "anchoring": 80,
      "finishing": 75,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 82,
      "experience": 76,
      "consistency": 78,
      "recentForm": 76
    }
  },
  "cat_267": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 25,
    "tacticalTags": [
      "Opener",
      "Top Order"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 71,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_268": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 37,
    "tacticalTags": [
      "Top Order",
      "Middle Order",
      "Part-time Bowl"
    ],
    "attributes": {
      "powerHitting": 87,
      "anchoring": 84,
      "finishing": 79,
      "paceBowling": 5,
      "spinBowling": 34,
      "deathBowling": 14,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 80
    }
  },
  "cat_269": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 24,
    "tacticalTags": [
      "Top Order",
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 71,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_270": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 31,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 76,
      "anchoring": 68,
      "finishing": 24,
      "paceBowling": 72,
      "spinBowling": 5,
      "deathBowling": 58,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 81
    }
  },
  "cat_271": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 34,
    "tacticalTags": [
      "Finisher",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 80,
      "anchoring": 72,
      "finishing": 86,
      "paceBowling": 76,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 82,
      "experience": 76,
      "consistency": 78,
      "recentForm": 76
    }
  },
  "cat_272": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 35,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 84,
      "anchoring": 76,
      "finishing": 64,
      "paceBowling": 80,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "cat_273": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 35,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 80,
      "anchoring": 72,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 76,
      "deathBowling": 38,
      "fielding": 82,
      "experience": 76,
      "consistency": 78,
      "recentForm": 76
    }
  },
  "cat_274": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 28,
    "tacticalTags": [
      "Middle Order",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 76,
      "anchoring": 68,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 72,
      "deathBowling": 38,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 81
    }
  },
  "cat_275": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 31,
    "tacticalTags": [
      "Finisher",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 80,
      "anchoring": 72,
      "finishing": 86,
      "paceBowling": 5,
      "spinBowling": 58,
      "deathBowling": 38,
      "fielding": 82,
      "experience": 84,
      "consistency": 78,
      "recentForm": 81
    }
  },
  "cat_276": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 28,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 84,
      "anchoring": 76,
      "finishing": 48,
      "paceBowling": 80,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "cat_277": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 34,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 84,
      "anchoring": 76,
      "finishing": 24,
      "paceBowling": 80,
      "spinBowling": 5,
      "deathBowling": 58,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "cat_278": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 24,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 76,
      "anchoring": 68,
      "finishing": 48,
      "paceBowling": 72,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_279": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 34,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 87,
      "spinBowling": 5,
      "deathBowling": 88,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "cat_280": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 28,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 75
    }
  },
  "cat_281": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 34,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "p_harshal": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "tacticalTags": [
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 44,
      "anchoring": 30,
      "finishing": 42,
      "paceBowling": 84,
      "spinBowling": 5,
      "deathBowling": 91,
      "fielding": 78,
      "experience": 90,
      "consistency": 85,
      "recentForm": 85
    }
  },
  "cat_283": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 38,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 62,
      "consistency": 74,
      "recentForm": 75
    }
  },
  "cat_284": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 35,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 75
    }
  },
  "cat_285": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 30,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 75
    }
  },
  "cat_286": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 20,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_287": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 31,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 87,
      "spinBowling": 5,
      "deathBowling": 88,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "cat_288": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 31,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_289": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 32,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_290": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 29,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 83,
      "spinBowling": 5,
      "deathBowling": 84,
      "fielding": 82,
      "experience": 84,
      "consistency": 78,
      "recentForm": 80
    }
  },
  "cat_291": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 39,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 83,
      "spinBowling": 5,
      "deathBowling": 84,
      "fielding": 82,
      "experience": 84,
      "consistency": 78,
      "recentForm": 80
    }
  },
  "cat_292": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 25,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 87,
      "spinBowling": 5,
      "deathBowling": 88,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 80
    }
  },
  "cat_293": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 23,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_294": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 22,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_295": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 29,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_296": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 23,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_297": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 33,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_298": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 25,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_299": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 28,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_300": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 29,
    "tacticalTags": [
      "Finisher"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 77,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_301": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 30,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_302": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 28,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_303": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 26,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_304": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 24,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_305": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 27,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_306": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 30,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_307": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm wrist spin",
    "age": 19,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_308": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 29,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_309": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 24,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_310": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 25,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_311": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 29,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_312": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 24,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_313": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 29,
    "tacticalTags": [
      "Middle Order",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 58,
      "deathBowling": 38,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_314": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 25,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_315": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 30,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_316": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 26,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_317": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 21,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_318": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 33,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_319": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 22,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_320": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 24,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_321": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 28,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_322": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 27,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_323": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 26,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_324": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 20,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_325": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 21,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_326": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 28,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_327": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 32,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_328": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 22,
    "tacticalTags": [
      "Middle Order",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 66,
      "anchoring": 60,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_329": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 27,
    "tacticalTags": [
      "Finisher",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 46,
      "anchoring": 18,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_330": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 36,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_331": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 33,
    "tacticalTags": [
      "Finisher",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 46,
      "anchoring": 18,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_332": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 33,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_333": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 30,
    "tacticalTags": [
      "Finisher",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 46,
      "anchoring": 18,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_334": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 33,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 80,
      "anchoring": 72,
      "finishing": 64,
      "paceBowling": 76,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 82,
      "experience": 76,
      "consistency": 78,
      "recentForm": 76
    }
  },
  "cat_335": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 29,
    "tacticalTags": [
      "Middle Order",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 84,
      "anchoring": 76,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 80,
      "deathBowling": 38,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "cat_336": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 35,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 80,
      "anchoring": 72,
      "finishing": 64,
      "paceBowling": 76,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 82,
      "experience": 76,
      "consistency": 78,
      "recentForm": 76
    }
  },
  "cat_337": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 22,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 76,
      "anchoring": 68,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 72,
      "deathBowling": 54,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_338": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 31,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 84,
      "anchoring": 76,
      "finishing": 48,
      "paceBowling": 80,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 81
    }
  },
  "cat_339": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 28,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 80,
      "anchoring": 72,
      "finishing": 48,
      "paceBowling": 76,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 82,
      "experience": 76,
      "consistency": 78,
      "recentForm": 76
    }
  },
  "cat_340": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 27,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 80,
      "anchoring": 72,
      "finishing": 48,
      "paceBowling": 76,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 82,
      "experience": 76,
      "consistency": 78,
      "recentForm": 76
    }
  },
  "cat_341": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 30,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 87,
      "spinBowling": 5,
      "deathBowling": 88,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "cat_342": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 30,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 83,
      "spinBowling": 5,
      "deathBowling": 84,
      "fielding": 82,
      "experience": 84,
      "consistency": 78,
      "recentForm": 80
    }
  },
  "cat_343": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 31,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_344": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 34,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 75
    }
  },
  "cat_345": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 27,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 87,
      "spinBowling": 5,
      "deathBowling": 88,
      "fielding": 86,
      "experience": 84,
      "consistency": 82,
      "recentForm": 85
    }
  },
  "cat_346": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 39,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_347": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 30,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 83,
      "spinBowling": 5,
      "deathBowling": 84,
      "fielding": 82,
      "experience": 84,
      "consistency": 78,
      "recentForm": 81
    }
  },
  "cat_349": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm medium",
    "age": 22,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_350": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 24,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_351": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 30,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_352": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 32,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 58,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_354": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 25,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_355": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 29,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_356": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 30,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_357": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 26,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_358": {
    "role": "Spin Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 32,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_359": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 40,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_360": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 28,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_361": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 22,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_362": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 30,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_363": {
    "role": "Spin Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm wrist spin",
    "age": 25,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_364": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 31,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_365": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 24,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_366": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 27,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_367": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 25,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 76
    }
  },
  "cat_368": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 29,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_369": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 30,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 79,
      "anchoring": 76,
      "finishing": 71,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_370": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 30,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 76
    }
  },
  "cat_371": {
    "role": "Wicketkeeper Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 34,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 80,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_372": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 28,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_373": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 29,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_374": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 25,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_375": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast",
    "age": 30,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_376": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 30,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_377": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 26,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_378": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 34,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_380": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 21,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 76
    }
  },
  "cat_381": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 24,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_382": {
    "role": "Spin Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 32,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_383": {
    "role": "Spin Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 36,
    "tacticalTags": [
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_384": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 27,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_385": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 23,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 64,
      "anchoring": 62,
      "finishing": 62,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_386": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 24,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_387": {
    "role": "Spin Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 22,
    "tacticalTags": [
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_388": {
    "role": "Spin Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 23,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_389": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 21,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_390": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 29,
    "tacticalTags": [
      "Middle Order",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 80,
      "anchoring": 72,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 76,
      "deathBowling": 38,
      "fielding": 82,
      "experience": 76,
      "consistency": 78,
      "recentForm": 81
    }
  },
  "cat_391": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 23,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 76,
      "anchoring": 68,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 72,
      "deathBowling": 54,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 81
    }
  },
  "cat_392": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 37,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 80,
      "anchoring": 72,
      "finishing": 48,
      "paceBowling": 76,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 82,
      "experience": 76,
      "consistency": 78,
      "recentForm": 76
    }
  },
  "cat_393": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 29,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 76,
      "anchoring": 68,
      "finishing": 64,
      "paceBowling": 72,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_394": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 34,
    "tacticalTags": [
      "Finisher"
    ],
    "attributes": {
      "powerHitting": 80,
      "anchoring": 72,
      "finishing": 86,
      "paceBowling": 76,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 82,
      "experience": 76,
      "consistency": 78,
      "recentForm": 76
    }
  },
  "cat_395": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 23,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 76,
      "anchoring": 68,
      "finishing": 64,
      "paceBowling": 72,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_396": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 36,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 83,
      "spinBowling": 5,
      "deathBowling": 84,
      "fielding": 82,
      "experience": 84,
      "consistency": 78,
      "recentForm": 81
    }
  },
  "cat_397": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 28,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 80
    }
  },
  "cat_398": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 33,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 83,
      "spinBowling": 5,
      "deathBowling": 84,
      "fielding": 82,
      "experience": 76,
      "consistency": 78,
      "recentForm": 80
    }
  },
  "cat_399": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 35,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 75
    }
  },
  "cat_400": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 20,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_401": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 20,
    "tacticalTags": [
      "Middle Order",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 64,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_402": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm medium",
    "age": 24,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 58,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_403": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 20,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 76
    }
  },
  "cat_404": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 30,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_405": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 21,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_406": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 25,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_407": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 28,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 74,
      "anchoring": 71,
      "finishing": 66,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_408": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 28,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_409": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 26,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_410": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 22,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_411": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 26,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_412": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 27,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_413": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 31,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_414": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 31,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_415": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 29,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_416": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 28,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_417": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 27,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_418": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 24,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_419": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 28,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_420": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 34,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_421": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 31,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_422": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 24,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_423": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 30,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_424": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 23,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_425": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm medium",
    "age": 28,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_426": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 23,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_427": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 21,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 76
    }
  },
  "cat_428": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 21,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_429": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 29,
    "tacticalTags": [
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_430": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 20,
    "tacticalTags": [
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_431": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 23,
    "tacticalTags": [
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_432": {
    "role": "Spin Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 24,
    "tacticalTags": [
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 76
    }
  },
  "cat_433": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 23,
    "tacticalTags": [
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_434": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 22,
    "tacticalTags": [
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 76
    }
  },
  "cat_435": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Legbreak / Offbreak",
    "tacticalTags": [
      "Finisher",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 46,
      "anchoring": 18,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 74,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_436": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 32,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_437": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm medium",
    "age": 31,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_438": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 27,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_439": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 29,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_440": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 29,
    "tacticalTags": [
      "Powerplay Bowler",
      "Death Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 79,
      "spinBowling": 5,
      "deathBowling": 80,
      "fielding": 78,
      "experience": 76,
      "consistency": 74,
      "recentForm": 76
    }
  },
  "cat_441": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm wrist spin",
    "age": 22,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_442": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 25,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_443": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 30,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_444": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 27,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_445": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 33,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_446": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 19,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_447": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 27,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_448": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 28,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_450": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 23,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_451": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 27,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 66,
      "anchoring": 60,
      "finishing": 64,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_452": {
    "role": "Fast Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 23,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_453": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 26,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_455": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 27,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_456": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 21,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_459": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 26,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_460": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 28,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_461": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 30,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 76
    }
  },
  "cat_462": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 22,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_463": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 20,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_464": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 20,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_465": {
    "role": "Spin Bowler",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 27,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_466": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 30,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_467": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 25,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_468": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Left-arm fast-medium",
    "age": 25,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 76
    }
  },
  "cat_469": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 19,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_470": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 22,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_472": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 19,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 64,
      "anchoring": 62,
      "finishing": 62,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 76
    }
  },
  "cat_473": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 28,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_474": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 26,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_475": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 25,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 64,
      "anchoring": 62,
      "finishing": 62,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_476": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 24,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_477": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 32,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_478": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 24,
    "tacticalTags": [
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 24,
      "anchoring": 18,
      "finishing": 24,
      "paceBowling": 74,
      "spinBowling": 5,
      "deathBowling": 66,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_479": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 28,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_480": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_481": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 23,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_482": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 30,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_483": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 20,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_484": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 24,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_485": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast",
    "age": 25,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_487": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Does not bowl",
    "age": 30,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_488": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "All-round bowling",
    "age": 20,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_489": {
    "role": "Fast Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 24,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_491": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 24,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_492": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 23,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_493": {
    "role": "Batter",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 28,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_494": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 29,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_495": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 23,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_496": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 22,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_497": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "All-round bowling",
    "age": 22,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_498": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm medium",
    "age": 29,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_499": {
    "role": "Batter",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 28,
    "tacticalTags": [
      "Middle Order"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 5,
      "deathBowling": 5,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_500": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 26,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_502": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 22,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_503": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 24,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_504": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "All-round bowling",
    "age": 31,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_505": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 29,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_506": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 28,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_507": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm fast-medium",
    "age": 24,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 67,
      "spinBowling": 5,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_508": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 23,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_509": {
    "role": "Bowling All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 20,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_510": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 30,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_511": {
    "role": "Batting All-rounder",
    "battingStyle": "Left-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 21,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_512": {
    "role": "Batting All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 22,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 64,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 38,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_513": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm legbreak",
    "age": 31,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Wrist Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_515": {
    "role": "Spin Bowler",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Slow left-arm orthodox",
    "age": 27,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 24,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 58,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  },
  "cat_516": {
    "role": "Bowling All-rounder",
    "battingStyle": "Right-hand bat",
    "bowlingStyle": "Right-arm offbreak",
    "age": 22,
    "tacticalTags": [
      "Middle Order",
      "Powerplay Bowler",
      "Finger Spin"
    ],
    "attributes": {
      "powerHitting": 71,
      "anchoring": 63,
      "finishing": 48,
      "paceBowling": 5,
      "spinBowling": 67,
      "deathBowling": 54,
      "fielding": 75,
      "experience": 62,
      "consistency": 69,
      "recentForm": 74
    }
  }
};
