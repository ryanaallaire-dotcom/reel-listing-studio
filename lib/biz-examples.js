// Reel Business Studio example reels: 4 sample photos per industry (AI-made, clearly labelled as samples on the page)
// and the AI motion clip made from each. The server fetches each file once from the AI service's storage and serves it
// from this site, so the studio can draw the clips into a video (browsers won't draw another site's video).
// The sample businesses are made up; their phone numbers are in the 555-01xx range that's reserved for fiction.
export const BIZ_EXAMPLES = {
  "exotic": {
    "biz": {
      "agent": "Apex & Alder Motorcars",
      "headline": "Hand-picked exotics, ready now",
      "cta": "Book a private showing",
      "brokerage": "By appointment, 7 days a week",
      "phone": "(612) 555-0138"
    },
    "tour": "Exterior · cockpit · wheels · the reveal",
    "shots": [
      {
        "caption": "Just landed on our floor",
        "image": "https://v3b.fal.media/files/b/0ab5a9e3/pBnKvIELar-qsebD9Ia2l_047c0cd66bdd4283b73e89c2e3289b86.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5aa0c/Jc4YSzlykEJmqWoyZ9-4v_MDvOopNo.mp4"
      },
      {
        "caption": "Step into the cockpit",
        "image": "https://v3b.fal.media/files/b/0ab5a5cb/RqluGAX24B3MYRkhEv0qa_8a680c4312854b11a05246a1761ac337.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5aa30/M8bpb06YcsyR0U2LOa9ut_0xesOoR4.mp4"
      },
      {
        "caption": "Every detail, up close",
        "image": "https://v3b.fal.media/files/b/0ab5a9e3/Trz7WmQttwXAK3LrzalXl_af59692eb3e14b6cb670e7df56819243.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5aa14/ieyISF0LH2toKMuXRgrJ0_cueWAJRY.mp4"
      },
      {
        "caption": "Yours to drive home",
        "image": "https://v3b.fal.media/files/b/0ab5a9e3/Ao_3Tss1BdijO9tASCUya_e23aaa0952ae4a1386ecbd7e08af50de.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5aa0b/0G4hvbKWSzF16vZ807EKd_RZVGbeLC.mp4"
      }
    ]
  },
  "rv": {
    "biz": {
      "agent": "Long Road Coachworks",
      "headline": "Luxury motorcoaches, road-ready",
      "cta": "Tour one this weekend",
      "brokerage": "Open daily 9 AM to 6 PM",
      "phone": "(612) 555-0147"
    },
    "tour": "Campsite · living area · galley · bedroom",
    "shots": [
      {
        "caption": "Your next view",
        "image": "https://v3b.fal.media/files/b/0ab5a5a4/JXm0MmddVtGtw67efuLDy_f2d32ad9a4174ea1b0f848c9ea2b9a11.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5dd/P3cEnVrEqHdvERAF6EIZR_XsuHSxlZ.mp4"
      },
      {
        "caption": "Room to breathe",
        "image": "https://v3b.fal.media/files/b/0ab5a5a5/Y_w72eFlfVgfy-ngJeT8v_224012c5ea9c4079aab8b836c57bf0aa.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5dc/tqGlJhW3mLZBdCIXFbDmc_s2j6Tabl.mp4"
      },
      {
        "caption": "A chef's galley",
        "image": "https://v3b.fal.media/files/b/0ab5a5a4/KvepMERQWiHaxqqY67Yvn_05810c259e234096b7e0a6f44c272ab4.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5dc/W_IIPNidJWBR5MllS50j8_v9t2vlpy.mp4"
      },
      {
        "caption": "Wake up anywhere",
        "image": "https://v3b.fal.media/files/b/0ab5a5a4/t4jsBCqb8UZlN5C9S8a_n_9b2ba4f3f8a34fa4a8cde5b293c5e5b1.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5de/fw4aK4r4mU1ZnCwCa06XZ_0RXzSsHE.mp4"
      }
    ]
  },
  "yacht": {
    "biz": {
      "agent": "Bluewake Yacht Sales",
      "headline": "Brokerage yachts, ready for the season",
      "cta": "Book a sea trial",
      "brokerage": "Showings by appointment",
      "phone": "(612) 555-0153"
    },
    "tour": "At anchor · salon · helm · aft deck",
    "shots": [
      {
        "caption": "Ready for the season",
        "image": "https://v3b.fal.media/files/b/0ab5a9cf/Vnnx1SYTt73vL14ym9xNw_18d8b75ad57144348cbba5a6d4bc6a28.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a9ef/oLCqQGgtFkcrfknj_62rc_oMSTyJyb.mp4"
      },
      {
        "caption": "The main salon",
        "image": "https://v3b.fal.media/files/b/0ab5a5a4/6UmnNWXEySk5mO-w4QcCu_ca0d2080444e43fdba4d900991299eef.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5dc/lezHKlzVWeXZgjymj2JzL_lDol7zbM.mp4"
      },
      {
        "caption": "Take the helm",
        "image": "https://v3b.fal.media/files/b/0ab5a5a5/JfRu66y0iICs2o4KVtcQE_15771eba45244be99183ee7994b4106d.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5de/BVBnkbbyOM2SBOidvgaBI_7YiwFo05.mp4"
      },
      {
        "caption": "Sunsets on the aft deck",
        "image": "https://v3b.fal.media/files/b/0ab5a5a5/_aMsrSC1dmr62ilZvohKB_179305f2e3334ca185d5d83b042cd90b.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5de/DaTKkm90t3tlyAztf7GgB_4KMTAfi5.mp4"
      }
    ]
  },
  "toys": {
    "biz": {
      "agent": "Throttle Ridge Powersports",
      "headline": "Toys for every season",
      "cta": "Test ride Saturday",
      "brokerage": "Open Tuesday to Saturday",
      "phone": "(612) 555-0162"
    },
    "tour": "Trail · lake · snow · showroom",
    "shots": [
      {
        "caption": "Trail season",
        "image": "https://v3b.fal.media/files/b/0ab5a9e2/5NKv-gA3NAvJ53AaWMCtn_44b985222ef4412fb70203ad634b436f.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5aa0c/d4YDkHnfKHfSEvIHHIgyz_vFh9HW5Z.mp4"
      },
      {
        "caption": "Lake season",
        "image": "https://v3b.fal.media/files/b/0ab5a9cf/-o0fkrZMI9w3xqbuhjaZD_a6ae0c654cea496db41e88d8c68a55da.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a9f6/rIzHiAhwuUnnUp6k-hA-l_Ms6iFGIz.mp4"
      },
      {
        "caption": "Snow season",
        "image": "https://v3b.fal.media/files/b/0ab5a9e3/4F-j__i9_Th7pJ_uqM71a_c8024e5c9d754cdaad76936419f614e4.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5aa31/T5Lr122X5NSXBkCh90R0x_S8rQWKyL.mp4"
      },
      {
        "caption": "Every season starts here",
        "image": "https://v3b.fal.media/files/b/0ab5aa23/ZNpebK7fmCTpvr3uQxRkX_0d41434907754e9886218bb664a033a7.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5aa50/nkEA-8gS6-JwHiFnC-hP0_Ki2F8dOG.mp4"
      }
    ]
  },
  "moto": {
    "biz": {
      "agent": "Ironbend Motorcycles",
      "headline": "Touring and cruiser bikes in stock",
      "cta": "Book a test ride",
      "brokerage": "Open Monday to Saturday",
      "phone": "(612) 555-0129"
    },
    "tour": "Showroom · engine · cockpit · open road",
    "shots": [
      {
        "caption": "Just rolled in",
        "image": "https://v3b.fal.media/files/b/0ab5aa23/GjFw_8xznCZkNN38hTe39_8ed4890c27b0498cb19432a8cc68a8a1.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5aa73/6YhnIdU3WmZnaDgLHKsND_k16-moto-0.mp4"
      },
      {
        "caption": "Chrome, top to bottom",
        "image": "https://v3b.fal.media/files/b/0ab5a5ad/AQoScX-jW7Wqg4kTX_X6H_83a61b0f573c4df1a34b59fbbff6f9f0.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5dd/FX8qZUMUgomvl7qAFg3TL_WsabCRgu.mp4"
      },
      {
        "caption": "Built for the long haul",
        "image": "https://v3b.fal.media/files/b/0ab5a5ae/VXgiM9cVNQdmjsLfnq6Xh_d6abdaca4620455382e5acbccc280b60.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5e1/r1OCJj20e7fjs5Tbk6twK_3ZEcJqzb.mp4"
      },
      {
        "caption": "The open road is waiting",
        "image": "https://v3b.fal.media/files/b/0ab5aa00/U_bD2L0NpFoPCC73LPx4-_25d7711157b644348e3447b3885ac2e0.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5aa36/o394H0rU6FowbGPSp6-uF_OmpxOL0x.mp4"
      }
    ]
  },
  "aircraft": {
    "biz": {
      "agent": "Tailwind Aircraft Brokers",
      "headline": "Pre-owned aircraft, ready to fly",
      "cta": "Schedule a viewing",
      "brokerage": "Viewings by appointment",
      "phone": "(612) 555-0176"
    },
    "tour": "Ramp · glass cockpit · cabin · sunset",
    "shots": [
      {
        "caption": "Fresh to market",
        "image": "https://v3b.fal.media/files/b/0ab5a5ad/0tU4KrGNs_66a4v0YUq0F_42bea3759679496499edf87feee31305.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5dd/utaXrt4inA7naUE_-Wfz5_FVh6HEwT.mp4"
      },
      {
        "caption": "A modern glass cockpit",
        "image": "https://v3b.fal.media/files/b/0ab5a5ad/lFcivO-18PqBTS1RQefO8_6ad44e926c2145fc9770cce37ce2007c.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5aa59/7hmiX-OviU4m2sYUaytkJ_rbsht-aircraft-1-trim.mp4"
      },
      {
        "caption": "Club seating for six",
        "image": "https://v3b.fal.media/files/b/0ab5a5ae/Whs3Sr1mOkgCs8ZJ2AhK1_eb1452c030e44c4ebed4bfb27da07708.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a9ed/gQ7Djg4pzy-Aa3EOze_mk_syoU621s.mp4"
      },
      {
        "caption": "Ready when you are",
        "image": "https://v3b.fal.media/files/b/0ab5a5ae/FVVRtuTgVmMj50mPdYXTR_3874f92e7125454faf628c40cb836288.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5ec/E9HzcZg-DJM2zc8Mtu_vz_pdK4HPei.mp4"
      }
    ]
  },
  "charter": {
    "biz": {
      "agent": "Altair Private Jets",
      "headline": "Private flights on your schedule",
      "cta": "Request a quote",
      "brokerage": "Available 24/7",
      "phone": "(612) 555-0185"
    },
    "tour": "Tarmac · cabin · window seat · night",
    "shots": [
      {
        "caption": "Wheels up when you are",
        "image": "https://v3b.fal.media/files/b/0ab5a5ae/iwFnKMD7kTp2JhENUoI0B_28f1b2827b8c4fdfbdd92f3cae040d5b.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5ed/VM2dOywWqp8tq1h72l2lb_nz5mgKBf.mp4"
      },
      {
        "caption": "No lines. No crowds.",
        "image": "https://v3b.fal.media/files/b/0ab5a5ae/l0lsq1CKm4mNeDKTT2b6y_385829f0f1b7423198765c5858e8160b.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5ec/oQsfD-xIyNwiLr0hcb51f_4JV52lIi.mp4"
      },
      {
        "caption": "Every seat has a window",
        "image": "https://v3b.fal.media/files/b/0ab5a5af/AOe_QudW9-qHF5pK30WEv_bc240cc6f2a840da80a34a7442a41f02.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5ec/FdMRXgIuEI4Gd0q6dqMPE_j6apbGom.mp4"
      },
      {
        "caption": "Your flight, your way",
        "image": "https://v3b.fal.media/files/b/0ab5a5cb/YlDrd6W8n9d6CS9j02f6o_d08dfd3fd52d484cbc3f31b2337d9f6b.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a61a/3JK74h33cweDniuZgxIGD_L8lAXHsY.mp4"
      }
    ]
  },
  "jewelry": {
    "biz": {
      "agent": "Marlowe & Finch Jewelers",
      "headline": "Fine watches and diamonds",
      "cta": "Book a private viewing",
      "brokerage": "Tuesday to Saturday, 10 to 6",
      "phone": "(612) 555-0114"
    },
    "tour": "Watch · diamond · movement · boutique",
    "shots": [
      {
        "caption": "New in the case",
        "image": "https://v3b.fal.media/files/b/0ab5a5cb/JBuwlE7eO25ymZDZOR8_O_8f5a0874a7b94689aad73b7daa633958.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a620/teUYmUCVIDjLVfGhV_BX6_pCWMh9is.mp4"
      },
      {
        "caption": "One of a kind",
        "image": "https://v3b.fal.media/files/b/0ab5a5af/wWz97SR_qFHo8jIzZ4v70_b3f024ff3e27406c857c9f6b85f01f67.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5ec/oq5YYbA0_6ovALcUj3bo6_eAM1d6fd.mp4"
      },
      {
        "caption": "Look closer",
        "image": "https://v3b.fal.media/files/b/0ab5a5cb/uMZojFAICMZiHPeD5EOWJ_8c4398c61c034d2886800e627396de3d.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a61d/ihbONnJ7FKAmHFePp8mgc_Nh3366Cb.mp4"
      },
      {
        "caption": "See it in person",
        "image": "https://v3b.fal.media/files/b/0ab5a5ae/-jbNBUT0wJnTY-plWnLWn_7437bf6aff434c6f97f5dea290ed7f53.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5ec/7S3FR8PJdDwWQ9y6GxkeJ_I1zAayqz.mp4"
      }
    ]
  },
  "builder": {
    "biz": {
      "agent": "Cedar & Stone Builders",
      "headline": "Custom homes and luxury remodels",
      "cta": "Tour our latest build",
      "brokerage": "Design consults by appointment",
      "phone": "(612) 555-0193"
    },
    "tour": "Exterior · great room · kitchen · pool",
    "shots": [
      {
        "caption": "Built from the ground up",
        "image": "https://v3b.fal.media/files/b/0ab5a5b0/te_EPz4kSbWs1O44kdwlB_22d6d87f08c6421fa1d6a7422a7e00ed.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5eb/U4LHoVE2MiTBZGrVrA-ya_2WD5YRXl.mp4"
      },
      {
        "caption": "Designed around how you live",
        "image": "https://v3b.fal.media/files/b/0ab5a5b0/VeC6IcFJijXIxu3okHdnP_d56006bf2cd34601aaedf96591dc918d.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5ed/a343oO3pLLjF3eZ2B3DA4_ODCsI9M6.mp4"
      },
      {
        "caption": "Every finish, hand-picked",
        "image": "https://v3b.fal.media/files/b/0ab5aa65/6ByPZ3_khOFh2KmzAd7pr_rbsht-builder-2-trim.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5aa65/XW3-1A6NrHWaNoxQEANgx_rbsht-builder-2-trim.mp4"
      },
      {
        "caption": "Your build is next",
        "image": "https://v3b.fal.media/files/b/0ab5a5b0/JJh1LMSceqoK1Jsvfzts1_b39c1de5e31a45c78e11fa6171578a52.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5ea/xgnuihgkYR53EqoSjSfRy_Qm1sOBVu.mp4"
      }
    ]
  },
  "luxstay": {
    "biz": {
      "agent": "Ridgeview Luxury Stays",
      "headline": "Lakefront and mountain getaways",
      "cta": "Book your dates",
      "brokerage": "Book online anytime",
      "phone": "(612) 555-0121"
    },
    "tour": "Deck · fireplace · hot tub · suite",
    "shots": [
      {
        "caption": "Your getaway is ready",
        "image": "https://v3b.fal.media/files/b/0ab5a5b1/4eLy237vHEvWoCjOdnzVq_a058bff7c95e43ef9f91767bbc4d5223.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5ec/SyYCOjM2MLSaMsIIri8_M_2ndz4zbo.mp4"
      },
      {
        "caption": "Fire on, phones off",
        "image": "https://v3b.fal.media/files/b/0ab5a5b0/Sg88qD-ByNcrkYIeacPO__08e74327a6fe45c1a427f2649dcaf168.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5ea/4bs5DRrzSoPuYXWvlZpsH_uHrjjH5J.mp4"
      },
      {
        "caption": "Soak in the view",
        "image": "https://v3b.fal.media/files/b/0ab5a5b0/HDrM3vJhlY07dFOL2XqRW_46b07fd4b82e4effb236789d3243de1c.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5ec/VQdCC0d8F5TyuYWMLVmuV_FonVwWYF.mp4"
      },
      {
        "caption": "Wake up here",
        "image": "https://v3b.fal.media/files/b/0ab5a5b0/wF1BYaBgP1wGi0QodHKo8_8df693fe9b604394b35133b6b8eb81ea.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5ed/yS9V5t8lBIlObkVOypmC-_gofGCS3U.mp4"
      }
    ]
  },
  "restaurant": {
    "biz": {
      "agent": "Brick & Basil Pizza",
      "headline": "Wood-fired, every night",
      "cta": "Order tonight",
      "brokerage": "Open daily 11 AM to 10 PM",
      "phone": "(612) 555-0142"
    },
    "shots": [
      {
        "caption": "Straight from the oven",
        "image": "https://v3b.fal.media/files/b/0ab3c36d/K2e-zChLLvCRSnmj_iCan_9dd3c188afd94ec3a9d5a6b9e5e75b7b.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3bd/jX-dSP_da-jOKj_YQ5Pvm_bY9bHy8V.mp4"
      },
      {
        "caption": "The cheese pull",
        "image": "https://v3b.fal.media/files/b/0ab3c36d/2rAWqVUrVpKUX_zyHYx98_a1caefa5bf6a4e9aacd12e7f37c2d8c8.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3b8/OCy33aYBIAGzoYoejyYKP_EgUhnENM.mp4"
      },
      {
        "caption": "Fresh basil on every pie",
        "image": "https://v3b.fal.media/files/b/0ab51fe3/FXIc6Gplv0lisuhETH8oD_964f54ad830f45aa91d8453f6d9c5a75.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5200b/2aCZil-TkzDjqXybIkOFs_b4ZkQm1S.mp4"
      },
      {
        "caption": "Bring the whole crew",
        "image": "https://v3b.fal.media/files/b/0ab3c36d/iVco_ThmuO54vqKu4AZCR_967fa5b4543a4dc2a930664181f3e0c4.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3b3/bGq5W6a-rwYYYlYjdDAQY_VGqCGBI8.mp4"
      }
    ]
  },
  "bakery": {
    "biz": {
      "agent": "Golden Crust Bakery",
      "headline": "Baked fresh every morning",
      "cta": "Stop in today",
      "brokerage": "Open 6 AM to 2 PM",
      "phone": "(612) 555-0117"
    },
    "shots": [
      {
        "caption": "Made by hand",
        "image": "https://v3b.fal.media/files/b/0ab3c36d/fx0R_ywZ1jm0-KLZv7_Gl_89a337387c9345ebb76daeb036f6f8fe.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3ae/xfsyhlea22JglM67jaI30_lsMDfqag.mp4"
      },
      {
        "caption": "Fresh out of the oven",
        "image": "https://v3b.fal.media/files/b/0ab3c36d/VKXUG-ksndBJy02rUUIai_4263d6eccdc242d1a6ef60d89980a80c.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a9eb/15T-_Xpl_D3aQRGkCFJcr_S3CF805q.mp4"
      },
      {
        "caption": "Layer after layer",
        "image": "https://v3b.fal.media/files/b/0ab3c36d/a42K_R6ZqVbspdRQSwdnl_d44a324626c34f5286a1889639267400.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a9ec/MQXSzMHAzt5C570KGGQzp_tUtelRqR.mp4"
      },
      {
        "caption": "Something for everyone",
        "image": "https://v3b.fal.media/files/b/0ab3c36d/6xXYSnv5GviH_bvQfuom4_b9738400eb5f4e6493e01bf1152f7336.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3af/2aZtUBzZLrLfThbXFoWyO_hh05DPNk.mp4"
      }
    ]
  },
  "barber": {
    "biz": {
      "agent": "Sharp Line Barbers",
      "headline": "The cut that gets noticed",
      "cta": "Book your chair",
      "brokerage": "Walk-ins welcome",
      "phone": "(612) 555-0168"
    },
    "shots": [
      {
        "caption": "Walk in like this",
        "image": "https://v3b.fal.media/files/b/0ab3c36d/UuNHrbumRBZeye9lu7krO_98451b1cbafd4ac785fabef821327b04.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3b2/4He8AWrOvyrrqyA11qvPp_kXIA3dst.mp4"
      },
      {
        "caption": "Clean skin fade",
        "image": "https://v3b.fal.media/files/b/0ab3c36d/HtasH3k_N1m-_kceaWj6a_a8b8e173843d48c2a31e91249a748d68.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3b0/PNK1yF5M2xPu_WDsCEtyX_PjE7NJBu.mp4"
      },
      {
        "caption": "Razor-sharp lines",
        "image": "https://v3b.fal.media/files/b/0ab5a5e3/dMr9_w0NW8bevtQDfYGj2_1c96ba8aacb0405c93250febe83a2ad6.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5aa17/eE5CHOqtKthkH9wsIpwc2_barber-2-trim.mp4"
      },
      {
        "caption": "Walk out like this",
        "image": "https://v3b.fal.media/files/b/0ab3c36d/d-3yfbxHcRM4olYBKI-Rk_daebb8712b3b4c3a83217ab5c603065c.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3af/AAB2_PyhdozNl0OqgGUEz_XKcVErV8.mp4"
      }
    ]
  },
  "salon": {
    "biz": {
      "agent": "Luxe Hair Studio",
      "headline": "Hair you can't stop touching",
      "cta": "Book your appointment",
      "brokerage": "Tuesday to Saturday",
      "phone": "(612) 555-0133"
    },
    "shots": [
      {
        "caption": "The perfect blowout",
        "image": "https://v3b.fal.media/files/b/0ab3c36e/YmJHhmYAJKXiiFWeZjv7P_7415fcceac1343028dc31fe8a19955a2.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3af/HJZ_2VY2DNW2eFS9riN2s_O6jIv3CV.mp4"
      },
      {
        "caption": "Hand-painted balayage",
        "image": "https://v3b.fal.media/files/b/0ab3c36e/EZyKstBzzkDwUi1tMVrDQ_a323281c35454372aac38400121c68a7.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3af/R46fZ6fYCkgmkiS0e0xEx_iuRTunTV.mp4"
      },
      {
        "caption": "Soft, glossy waves",
        "image": "https://v3b.fal.media/files/b/0ab3c36d/D-lLLhj2G875ihTkoQLoa_9211d03fcb394a5fb786f2e8c3c15704.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5aa20/SbZPJusHJZk3f4Fw452QK_JllANEDE.mp4"
      },
      {
        "caption": "Your mirror moment",
        "image": "https://v3b.fal.media/files/b/0ab5a5dd/sboTaWYEBlXsUTDauWGwm_2abf03645dbb447c8b22abd373555216.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5f7/qEQ-Hy9nvliNgmPzZ_Ih3_esSxZ46n.mp4"
      }
    ]
  },
  "nails": {
    "biz": {
      "agent": "Polished Nail Bar",
      "headline": "Nails that get compliments",
      "cta": "Book your set",
      "brokerage": "Open 7 days",
      "phone": "(612) 555-0181"
    },
    "shots": [
      {
        "caption": "Flawless polish",
        "image": "https://v3b.fal.media/files/b/0ab3c36e/KXlb9IVXvGb3LdNUzgJzs_8e2692eed7d847ceb36b424bcd434663.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3b9/pSUVqOPvgOadHzzrdCtpi_EEOrsQXL.mp4"
      },
      {
        "caption": "Custom nail art",
        "image": "https://v3b.fal.media/files/b/0ab3c36e/fX_Si4dWuBamUozalivGL_d9fc3ce1bdd8443dbc7357a2126e1664.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3c0/VFTKcmDot6nKN3GTdS1W0_yGBGpoGs.mp4"
      },
      {
        "caption": "Cured to last",
        "image": "https://v3b.fal.media/files/b/0ab3c36e/NilAtAmg0gVcrpavjn_S8_5cde86029e5c44178e792b9a8cb4c5da.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3be/1VFcX40LuzQvTtLDMX4i5_4VlIVWGw.mp4"
      },
      {
        "caption": "Made to show off",
        "image": "https://v3b.fal.media/files/b/0ab3c36e/MS5f4NrzsKXVnd6u4JUwJ_4c4cbdbe5253419abcb236510aca9c30.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3bd/MXAsLDZnAeh1nnmpzai32_z3kWbtpE.mp4"
      }
    ]
  },
  "roofing": {
    "biz": {
      "agent": "Summit Roofing & Remodel",
      "headline": "Protect your biggest investment",
      "cta": "Get a free estimate",
      "brokerage": "Licensed and insured",
      "phone": "(612) 555-0109"
    },
    "shots": [
      {
        "caption": "A new roof, done right",
        "image": "https://v3b.fal.media/files/b/0ab3c36e/43sbVGhuOTCdJzt1Pm-XK_8248e6aa2962493b8ca6f0ecd525ce53.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3b7/APdq1i7bOVp7YcI34vHX4_MEtCyHyL.mp4"
      },
      {
        "caption": "Crews who care",
        "image": "https://v3b.fal.media/files/b/0ab3c36e/z8Q_D-7bqUuHQNUfWoYZx_4ef5a639a0d84d8fa0dc15d66a002202.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5aa33/ylPozPBkQs7DtTwLjnLzh_roofing-1-trim.mp4"
      },
      {
        "caption": "Kitchens that wow",
        "image": "https://v3b.fal.media/files/b/0ab3c36e/uzPJFvHsdoAdnXSUr_WjS_bb6d0f956b954e7697c730b0a4a58b3c.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3af/8R20FuKvbGYIYCulDz9c0_Cvtxzas2.mp4"
      },
      {
        "caption": "Curb appeal, restored",
        "image": "https://v3b.fal.media/files/b/0ab3c36e/omONZ_JXcUYVXTZFzRpRe_c2631638abd64340bdb8e43cdd5422b9.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3b1/w-iB28bCkXiXD1JTonyRl_qQqY95ym.mp4"
      }
    ]
  },
  "detailing": {
    "biz": {
      "agent": "Mirror Finish Detailing",
      "headline": "Your car, showroom ready",
      "cta": "Book a detail",
      "brokerage": "Mobile service available",
      "phone": "(612) 555-0155"
    },
    "shots": [
      {
        "caption": "The foam bath",
        "image": "https://v3b.fal.media/files/b/0ab5a5dd/tY1nrCI8WBXV_leDEYdyf_0a7fd4ff26764270b5796a41310d5252.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5f7/vNP4pHhIsqYYgfbjKsgxj_aLpqxzmM.mp4"
      },
      {
        "caption": "Water just beads off",
        "image": "https://v3b.fal.media/files/b/0ab3c36e/KpScLi1Ub5XAlNbQ4GLVU_8bcb28530b02496c8b6d57e88672dbab.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3be/C4MBlG7lHW1tFueyIiYLU_wBcwPL5m.mp4"
      },
      {
        "caption": "Paint correction",
        "image": "https://v3b.fal.media/files/b/0ab3c36e/6t9Oyr8WwuMBdyOGPdohF_a3e2626923764651a72e91d09f55a811.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3c5/DQGy2j1gUEgZAPU4nJp-v_zdvyCQfY.mp4"
      },
      {
        "caption": "Showroom shine",
        "image": "https://v3b.fal.media/files/b/0ab3c36e/mXZwKwdPZqvLT2VlkCa0I_8ca39ace452340a8b6135437c496ef63.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3c4/DT8jCiXDwG7-NLTQVn8x9_jFAviU6j.mp4"
      }
    ]
  },
  "landscaping": {
    "biz": {
      "agent": "Green Edge Lawn & Landscape",
      "headline": "The best yard on the block",
      "cta": "Get a free quote",
      "brokerage": "Weekly and seasonal service",
      "phone": "(612) 555-0126"
    },
    "shots": [
      {
        "caption": "Stripes the neighbors notice",
        "image": "https://v3b.fal.media/files/b/0ab3c36e/XdZzf96z1HMQVsDnU1BF9_400f6517c11d450e8128d8c4d14b49de.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3c4/Cjdbm4Kzdc6jbE1qQV3oI_DqsuWXIr.mp4"
      },
      {
        "caption": "Clean, crisp hedges",
        "image": "https://v3b.fal.media/files/b/0ab3c36e/dxJCcw6lQPQZTNGs0fyTh_516c5bc758a54658b9beb6cbf1c1b6f2.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3c4/Pn83-JUtGvH4Zqx5yQfP4_uf3drulr.mp4"
      },
      {
        "caption": "Patios like new",
        "image": "https://v3b.fal.media/files/b/0ab3c36e/XTvChBgjjAUQgSzZAc9NX_9c68d88baf7a4585aed4bb22147bbb4e.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3bd/vj17_P0d_X5X7rwmF9GEA_v1rmGHFe.mp4"
      },
      {
        "caption": "Curb appeal that wows",
        "image": "https://v3b.fal.media/files/b/0ab3c36f/lejLVVMyx0Zur0skVgcTc_75530a07df314fee85eabe881dd81ff0.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3be/5xEfQ9PHOl5jNL_wXRxzL_hpcclb2N.mp4"
      }
    ]
  },
  "gym": {
    "biz": {
      "agent": "Iron Republic Fitness",
      "headline": "Stronger starts here",
      "cta": "Try a class free",
      "brokerage": "Open 5 AM to 11 PM",
      "phone": "(612) 555-0174"
    },
    "shots": [
      {
        "caption": "Lift heavy",
        "image": "https://v3b.fal.media/files/b/0ab5a9d3/9ojs4hc5dBrp6v_YLOjTL_J01bF4qv.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5aa17/U0KutpkfnhoJ2CAqyo-Ua_gym-0-trim.mp4"
      },
      {
        "caption": "Push your limits",
        "image": "https://v3b.fal.media/files/b/0ab3c36f/19_K0rMrQznEPZ8YHHdJT_bba8b10d2f3540808d65784c23d2820f.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3c0/8lardzLRXeLYomo1-r71P_D8RC25b9.mp4"
      },
      {
        "caption": "Ride with the crew",
        "image": "https://v3b.fal.media/files/b/0ab5a9d3/-EvNXXx_W_dTED0AQpGvz_8790009551214e6d9bb8b9425f60ac5e.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a9f3/-rWiGuVWR54IH_JVSk8mm_c5UZoaXS.mp4"
      },
      {
        "caption": "Room to train",
        "image": "https://v3b.fal.media/files/b/0ab51fe3/wENtXKSDY_ZlUYs2POD3i_857bbf6188e140d4b5ab4116d11af8f1.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab52008/v-PZTY3KwLjWeu5ZWrRn2_O107Ch6S.mp4"
      }
    ]
  },
  "medspa": {
    "biz": {
      "agent": "Glow Med Spa",
      "headline": "Skin that glows",
      "cta": "Book your facial",
      "brokerage": "By appointment",
      "phone": "(612) 555-0191"
    },
    "shots": [
      {
        "caption": "Your calm space",
        "image": "https://v3b.fal.media/files/b/0ab3c36f/9yYaiwamrtUdgW8xzH_BT_978f93f39ffb42ee87cf6def5d255040.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3ce/ltM8oNrZCY5y87fiFT9IQ_output.mp4"
      },
      {
        "caption": "LED facials",
        "image": "https://v3b.fal.media/files/b/0ab5a9e0/j0413wjLsmEKYMagy7dSF_medspa-1-clean.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a9f3/Cjy-DT-TCRellZ24map5z_faVhpajQ.mp4"
      },
      {
        "caption": "Clinical-grade skincare",
        "image": "https://v3b.fal.media/files/b/0ab5a5dd/lH2NEap3t-rFB5NHO0aq__9c7a9e5c8aac413b84785b0ea5476024.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab5a5f5/ODumuBcAFPMtGmwt0zkoo_uxAG28hW.mp4"
      },
      {
        "caption": "Leave glowing",
        "image": "https://v3b.fal.media/files/b/0ab3c36f/obVk8W06JdTW95HZVU2Uy_53f5aae0efb1466fb1c3b33180743cb6.jpg",
        "clip": "https://v3b.fal.media/files/b/0ab3c3ca/eJuow82HtUi3qV2_eCn_v_pq5BE1u6.mp4"
      }
    ]
  }
};

// only these files can be fetched, by industry and shot number, never by a URL someone sends
export function bizExampleUrl(industry, n, ext) {
  const ex = Object.hasOwn(BIZ_EXAMPLES, industry) ? BIZ_EXAMPLES[industry] : null;
  const shot = ex && Number.isInteger(n) ? ex.shots[n] : null;
  if (!shot) return null;
  const url = ext === "mp4" ? shot.clip : ext === "jpg" ? shot.image : null;
  return url && /^https:\/\/[a-z0-9]+\.fal\.media\//.test(url) ? url : null;
}
// what the pages get: names, captions and the sample business, never the storage addresses
export const bizExamplesPublic = () => Object.fromEntries(Object.entries(BIZ_EXAMPLES).map(([k, v]) => [k, { biz: v.biz, captions: v.shots.map(s => s.caption), ...(v.tour ? { tour: v.tour } : {}) }]));
