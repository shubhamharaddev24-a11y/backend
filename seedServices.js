const mongoose = require('mongoose');
require('dotenv').config({ path: __dirname + '/.env' });
const Service = require('./src/models/Service.model');

const initialServices = [
  // Photography
  {
    name: 'Pre-Wedding Shoot (Thane / Mumbai / Lonavala)',
    category: 'photography',
    price: 25000,
    minPrice: 15000,
    duration: 'Full Day',
    deliveryTime: '5-7 Days',
    description: 'Scenic outdoor pre-wedding couple photoshoot with color-graded raw highlights and 35 edited photos.',
    features: ['Sony A7IV / FX3 Full Frame', 'Drone Aerial Perspectives', '35 High-Res Retouched Images', '2 Reels Edited']
  },
  {
    name: 'Full Wedding Ceremony (Varmala, Pheras & Reception)',
    category: 'photography',
    price: 50000,
    minPrice: 30000,
    duration: 'Full Day',
    deliveryTime: '7-10 Days',
    description: 'Complete traditional Indian wedding day coverage with 2 candid photographers and traditional setups.',
    features: ['2 Professional Photographers', 'Candid & Traditional Coverage', 'Premium Leather Photobook Album', 'Full Raw Delivery']
  },
  {
    name: 'Engagement / Roka Ceremony',
    category: 'photography',
    price: 18000,
    minPrice: 12000,
    duration: 'Half Day',
    deliveryTime: '4-5 Days',
    description: 'Candid rings exchange, family portraiture, and stage ceremony highlights.',
    features: ['1 Lead Candid Photographer', 'All Stage & Family Group Photos', '25 Retouched Master Frames']
  },
  {
    name: 'Birthday & Family Function',
    category: 'photography',
    price: 10000,
    minPrice: 6000,
    duration: 'Half Day',
    deliveryTime: '3-4 Days',
    description: 'Joyful family event coverage, candid guest captures, cake cutting, and group setups.',
    features: ['1 Event Photographer', 'High-speed event flash equipment', 'Instant cloud gallery share']
  },
  {
    name: 'Maternity & Baby Shoot',
    category: 'photography',
    price: 12000,
    minPrice: 8000,
    duration: 'Half Day',
    deliveryTime: '4-5 Days',
    description: 'Intimate studio or outdoor motherhood session with creative backdrops and natural light.',
    features: ['Mother & Partner Portraits', 'Props & Concept Styling Assistance', '20 Fine-art Retouched Images']
  },
  {
    name: 'Fashion & Model Portrait',
    category: 'photography',
    price: 15000,
    minPrice: 10000,
    duration: 'Half Day',
    deliveryTime: '3-5 Days',
    description: 'High-end model test shoot, agency portfolio, lifestyle editorial or magazine lookbook.',
    features: ['Studio Strobe Lighting', '3 Wardrobe Changes', 'High-End Beauty Skin Retouching']
  },
  {
    name: 'Corporate / Social Event',
    category: 'photography',
    price: 20000,
    minPrice: 12000,
    duration: 'Full Day',
    deliveryTime: '3-5 Days',
    description: 'Conferences, gala awards, networking summits, and brand launching ceremonies.',
    features: ['Speaker Podiums & VIPs', 'Audience Reaction & Brand Booths', 'Same-Day PR Press Photos']
  },

  // Videography
  {
    name: 'Instagram Reel Shoot & Creative Direction',
    category: 'videography',
    price: 8000,
    minPrice: 5000,
    duration: 'Half Day',
    deliveryTime: '2-3 Days',
    description: 'Trendy vertical video production, viral sound integration, and creative hook direction.',
    features: ['4K 60fps Mobile / FX3 Capture', 'DJI Wireless Mic Audio', '3 Ready-to-Post Viral Reels']
  },
  {
    name: '4K Drone & Cinematic Wedding Highlights',
    category: 'videography',
    price: 20000,
    minPrice: 12000,
    duration: 'Full Day',
    deliveryTime: '5-7 Days',
    description: 'High-altitude cinematic aerial angles, venue reveals, and cinematic couple portraits.',
    features: ['Licensed Drone Pilot', 'DJI Mavic 3 Cine 4K 10-bit', '3-5 Min 4K Cinematic Teaser']
  },
  {
    name: 'Brand Promo / Commercial Ad Video',
    category: 'videography',
    price: 35000,
    minPrice: 20000,
    duration: 'Full Day',
    deliveryTime: '7-10 Days',
    description: 'High-production commercial video showcasing your product, studio space, or service brand.',
    features: ['Cinema Camera & Prime Lenses', 'Commercial Lighting Grid', 'Professional Voiceover & Sound Design']
  },
  {
    name: 'Music Video Production',
    category: 'videography',
    price: 45000,
    minPrice: 25000,
    duration: 'Full Day',
    deliveryTime: '10-14 Days',
    description: 'Full storyboard concept, multi-scene location shoot, and rhythmic Davinci Resolve color grading.',
    features: ['Director & Cinematographer', 'Ronin Gimbal Stabilization', 'Full Color Graded 4K Master']
  },
  {
    name: 'Video & Reel Editing (DaVinci Resolve)',
    category: 'videography',
    price: 5000,
    minPrice: 3000,
    duration: 'Custom',
    deliveryTime: '2 Days',
    description: 'Post-production editing for existing footage: sound mix, pacing, motion captions, and color grade.',
    features: ['DaVinci Resolve Studio Workflow', 'Dynamic Text Animations & Subtitles', 'Licensed Music Soundtrack']
  },

  // Digital & Creative Design
  {
    name: 'Logo & Brand Identity',
    category: 'digital',
    price: 7500,
    minPrice: 4000,
    duration: 'Custom',
    deliveryTime: '3-4 Days',
    description: 'Distinctive brand mark, typography selection, color palette, and vector brand guidelines.',
    features: ['3 Unique Logo Concepts', 'Vector SVG/EPS/PDF files', 'Social Media Profile Avatars']
  },
  {
    name: 'Digital Wedding Cards & Marathi Patrika',
    category: 'digital',
    price: 4000,
    minPrice: 2000,
    duration: 'Custom',
    deliveryTime: '2 Days',
    description: 'Traditional and royal digital invitations with Marathi/English script and animated WhatsApp video.',
    features: ['PDF E-Invite Multi-Page', 'MP4 Animated Story Invite', 'Unlimited text revisions']
  },
  {
    name: 'Social Media Banners & Event Flex',
    category: 'digital',
    price: 3500,
    minPrice: 1800,
    duration: 'Custom',
    deliveryTime: '1-2 Days',
    description: 'High-resolution print-ready flex hoardings, event backdrop banners, and digital flyers.',
    features: ['Large Format 300 DPI CMYK', 'Custom event typography', 'Instant print-ready PDF/TIFF']
  },
  {
    name: 'Custom Website / Web App (MERN)',
    category: 'digital',
    price: 25000,
    minPrice: 15000,
    duration: 'Custom',
    deliveryTime: '7-14 Days',
    description: 'Modern, high-performance responsive website or custom booking platform with database.',
    features: ['React & Tailwind Responsive Design', 'SEO Optimized & Fast Loading', 'Admin Dashboard & Contact Forms']
  },
  {
    name: 'Local SEO & Google Maps #1 Ranking',
    category: 'digital',
    price: 12000,
    minPrice: 8000,
    duration: 'Custom',
    deliveryTime: '30 Days',
    description: 'Optimize Google My Business profile, local citations, geo-tagged photo uploads, and reviews.',
    features: ['Top 3 Local Pack Optimization', '50+ High Authority Local Citations', 'Keyword rank tracking report']
  }
];

async function seed() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('Connected to MongoDB.');

    for (const item of initialServices) {
      await Service.findOneAndUpdate(
        { name: item.name },
        { ...item, isActive: true },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }

    const count = await Service.countDocuments();
    console.log(`Successfully seeded Services & Pricing Master! Total services: ${count}`);
    process.exit(0);
  } catch (err) {
    console.error('Seeding error:', err);
    process.exit(1);
  }
}

seed();
