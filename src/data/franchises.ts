import type { FranchiseCode, FranchiseInfo } from '../shared/types.ts';

export const FRANCHISES: FranchiseInfo[] = [
  {
    code: 'CSK',
    name: 'Chennai Super Kings',
    shortName: 'Chennai',
    city: 'Chennai',
    homeVenueId: 'chepauk',
    primaryColor: '#FACC15',
    secondaryColor: '#1E3A8A',
    titles: 5,
    strategy: {
      franchiseCode: 'CSK',
      philosophyTitle: 'Experience, Spin & Balance',
      description: 'Targets proven IPL veterans, multi-skill spinners suited for Chepauk, and calm middle-order finishers.',
      experienceBias: 0.75,
      aggression: 0.9,
      starChasing: 0.9,
      spinPriority: 1.35,
      pacePriority: 0.95,
      powerHittingPriority: 1.0,
      allRounderPriority: 1.25,
      indianCorePriority: 1.15,
      targetRoleQuotas: {
        openers: 3,
        middleOrder: 4,
        finishers: 3,
        wicketkeepers: 2,
        paceBowlers: 5,
        spinBowlers: 4,
        allRounders: 5
      }
    }
  },
  {
    code: 'MI',
    name: 'Mumbai Indians',
    shortName: 'Mumbai',
    city: 'Mumbai',
    homeVenueId: 'wankhede',
    primaryColor: '#2563EB',
    secondaryColor: '#F59E0B',
    titles: 5,
    strategy: {
      franchiseCode: 'MI',
      philosophyTitle: 'Explosive Batting & Express Pace',
      description: 'Prioritizes boundary-clearing top-order firepower, high-pace strike bowlers for Wankhede, and impact all-rounders.',
      experienceBias: 0.15,
      aggression: 1.18,
      starChasing: 1.22,
      spinPriority: 0.9,
      pacePriority: 1.32,
      powerHittingPriority: 1.3,
      allRounderPriority: 1.2,
      indianCorePriority: 1.2,
      targetRoleQuotas: {
        openers: 3,
        middleOrder: 4,
        finishers: 3,
        wicketkeepers: 2,
        paceBowlers: 6,
        spinBowlers: 3,
        allRounders: 4
      }
    }
  },
  {
    code: 'RCB',
    name: 'Royal Challengers Bengaluru',
    shortName: 'Bengaluru',
    city: 'Bengaluru',
    homeVenueId: 'chinnaswamy',
    primaryColor: '#DC2626',
    secondaryColor: '#D97706',
    titles: 0,
    strategy: {
      franchiseCode: 'RCB',
      philosophyTitle: 'Firepower & Death Bowling Repair',
      description: 'Invests heavily in six-hitting batters and finishers alongside tactical death-overs pace bowlers for Chinnaswamy.',
      experienceBias: 0.05,
      aggression: 1.22,
      starChasing: 1.28,
      spinPriority: 0.95,
      pacePriority: 1.25,
      powerHittingPriority: 1.35,
      allRounderPriority: 1.05,
      indianCorePriority: 1.0,
      targetRoleQuotas: {
        openers: 3,
        middleOrder: 4,
        finishers: 3,
        wicketkeepers: 2,
        paceBowlers: 6,
        spinBowlers: 3,
        allRounders: 4
      }
    }
  },
  {
    code: 'KKR',
    name: 'Kolkata Knight Riders',
    shortName: 'Kolkata',
    city: 'Kolkata',
    homeVenueId: 'eden_gardens',
    primaryColor: '#7C3AED',
    secondaryColor: '#F59E0B',
    titles: 3,
    strategy: {
      franchiseCode: 'KKR',
      philosophyTitle: 'Mystery Spin & T20 Aggressors',
      description: 'Aggressively pursues versatile T20 all-rounders, mystery/wrist spinners, and fearless powerplay attackers.',
      experienceBias: 0.0,
      aggression: 1.15,
      starChasing: 1.15,
      spinPriority: 1.3,
      pacePriority: 1.0,
      powerHittingPriority: 1.28,
      allRounderPriority: 1.35,
      indianCorePriority: 1.05,
      targetRoleQuotas: {
        openers: 3,
        middleOrder: 4,
        finishers: 3,
        wicketkeepers: 2,
        paceBowlers: 5,
        spinBowlers: 4,
        allRounders: 5
      }
    }
  },
  {
    code: 'DC',
    name: 'Delhi Capitals',
    shortName: 'Delhi',
    city: 'Delhi',
    homeVenueId: 'arun_jaitley',
    primaryColor: '#0284C7',
    secondaryColor: '#EF4444',
    titles: 0,
    strategy: {
      franchiseCode: 'DC',
      philosophyTitle: 'Balanced Lineup & Flexible Bowling',
      description: 'Builds a versatile Indian batting core with multi-phase bowlers capable of adapting to Kotla bounce.',
      experienceBias: -0.2,
      aggression: 1.0,
      starChasing: 1.0,
      spinPriority: 1.1,
      pacePriority: 1.12,
      powerHittingPriority: 1.1,
      allRounderPriority: 1.12,
      indianCorePriority: 1.25,
      targetRoleQuotas: {
        openers: 3,
        middleOrder: 4,
        finishers: 2,
        wicketkeepers: 2,
        paceBowlers: 5,
        spinBowlers: 3,
        allRounders: 4
      }
    }
  },
  {
    code: 'RR',
    name: 'Rajasthan Royals',
    shortName: 'Rajasthan',
    city: 'Jaipur',
    homeVenueId: 'sawai_mansingh',
    primaryColor: '#EC4899',
    secondaryColor: '#1D4ED8',
    titles: 1,
    strategy: {
      franchiseCode: 'RR',
      philosophyTitle: 'Young Indian Talent & Wrist Spin',
      description: 'Scouts high-upside young Indian batters, dynamic all-rounders, and attacking spinners suited to Jaipur.',
      experienceBias: -0.65,
      aggression: 1.05,
      starChasing: 0.92,
      spinPriority: 1.22,
      pacePriority: 1.08,
      powerHittingPriority: 1.15,
      allRounderPriority: 1.15,
      indianCorePriority: 1.32,
      targetRoleQuotas: {
        openers: 3,
        middleOrder: 4,
        finishers: 2,
        wicketkeepers: 2,
        paceBowlers: 5,
        spinBowlers: 4,
        allRounders: 4
      }
    }
  },
  {
    code: 'SRH',
    name: 'Sunrisers Hyderabad',
    shortName: 'Hyderabad',
    city: 'Hyderabad',
    homeVenueId: 'uppala',
    primaryColor: '#EA580C',
    secondaryColor: '#18181B',
    titles: 1,
    strategy: {
      franchiseCode: 'SRH',
      philosophyTitle: 'Ultra-Aggressive Batting & Pace Depth',
      description: 'Chases elite strike-rate openers, middle-overs enforcers, and high-pace wicket-taking quicks.',
      experienceBias: -0.1,
      aggression: 1.25,
      starChasing: 1.2,
      spinPriority: 0.88,
      pacePriority: 1.25,
      powerHittingPriority: 1.38,
      allRounderPriority: 1.1,
      indianCorePriority: 1.0,
      targetRoleQuotas: {
        openers: 3,
        middleOrder: 4,
        finishers: 3,
        wicketkeepers: 2,
        paceBowlers: 6,
        spinBowlers: 3,
        allRounders: 4
      }
    }
  },
  {
    code: 'PBKS',
    name: 'Punjab Kings',
    shortName: 'Punjab',
    city: 'Mullanpur',
    homeVenueId: 'mullanpur',
    primaryColor: '#E11D48',
    secondaryColor: '#94A3B8',
    titles: 0,
    strategy: {
      franchiseCode: 'PBKS',
      philosophyTitle: 'Opportunistic High-Value Targets',
      description: 'Maintains flexible purse reserves to enter late bidding wars for marquee stars and fast-bowling specialists.',
      experienceBias: -0.15,
      aggression: 1.3,
      starChasing: 1.32,
      spinPriority: 0.95,
      pacePriority: 1.22,
      powerHittingPriority: 1.25,
      allRounderPriority: 1.18,
      indianCorePriority: 1.1,
      targetRoleQuotas: {
        openers: 3,
        middleOrder: 4,
        finishers: 3,
        wicketkeepers: 2,
        paceBowlers: 6,
        spinBowlers: 3,
        allRounders: 4
      }
    }
  },
  {
    code: 'GT',
    name: 'Gujarat Titans',
    shortName: 'Gujarat',
    city: 'Ahmedabad',
    homeVenueId: 'narendra_modi',
    primaryColor: '#0EA5E9',
    secondaryColor: '#EAB308',
    titles: 1,
    strategy: {
      franchiseCode: 'GT',
      philosophyTitle: 'Disciplined Bowling & Dependable Batters',
      description: 'Favors high-economy bowlers, consistent top-order accumulators, and versatile all-rounders for Ahmedabad.',
      experienceBias: 0.2,
      aggression: 0.95,
      starChasing: 1.02,
      spinPriority: 1.12,
      pacePriority: 1.28,
      powerHittingPriority: 1.0,
      allRounderPriority: 1.22,
      indianCorePriority: 1.22,
      targetRoleQuotas: {
        openers: 3,
        middleOrder: 4,
        finishers: 3,
        wicketkeepers: 2,
        paceBowlers: 6,
        spinBowlers: 3,
        allRounders: 4
      }
    }
  },
  {
    code: 'LSG',
    name: 'Lucknow Super Giants',
    shortName: 'Lucknow',
    city: 'Lucknow',
    homeVenueId: 'ekana',
    primaryColor: '#14B8A6',
    secondaryColor: '#F97316',
    titles: 0,
    strategy: {
      franchiseCode: 'LSG',
      philosophyTitle: 'Tactical All-Rounders & Ekana Control',
      description: 'Targets multi-dimensional bowlers, adaptable middle-order anchors, and spin depth suited to Ekana.',
      experienceBias: 0.1,
      aggression: 1.02,
      starChasing: 1.05,
      spinPriority: 1.24,
      pacePriority: 1.12,
      powerHittingPriority: 1.08,
      allRounderPriority: 1.28,
      indianCorePriority: 1.15,
      targetRoleQuotas: {
        openers: 3,
        middleOrder: 4,
        finishers: 3,
        wicketkeepers: 2,
        paceBowlers: 5,
        spinBowlers: 4,
        allRounders: 5
      }
    }
  }
];

export const FRANCHISE_BY_CODE: Record<FranchiseCode, FranchiseInfo> = Object.fromEntries(
  FRANCHISES.map((f) => [f.code, f])
) as Record<FranchiseCode, FranchiseInfo>;
