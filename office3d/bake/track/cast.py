"""Who works at Track House. Colours are the garment dyes; `race` is MakeHuman's (asian, caucasian, african) shape mix."""
K = dict  # options for one garment
CORAL, CREAM, MOSS, INK, COBALT, BUTTER, SAGE, STONE = '#cf4f33', '#e6dcc9', '#40583c', '#25272d', '#1f46a8', '#dca032', '#7f9a78', '#8f8779'
JEANS = '#465e80'
tennis, runner, kicks, comfy = 'punkduck_tennis_shoes', 'punkduck_running_shoes_01', 'culturalibre_sneakers', 'punkduck_comfortable_sneakers'
def shoe(name, tint='#ffffff', gray=0.): return (name, tint, K(gray=gray, rough=.55, limit=5000))
def wear(name, tint, gain=1., **o): return (name, tint, K(gain=gain, **o))
def person(id, gender, age, race, skin, hair, eyes, brows, clothes, **o):
    return dict(id=id, gender=gender, age=age, race=race, skin=skin, hair=hair, eyes=eyes, brows=brows, wear=clothes, **o)
MAN, WOMAN = .98, .02
CAST = [
    person('jarvis', MAN, .52, (.2, .6, .2), 'middleage_caucasian_male', ('short02', '#3a2c24'), 'brown', 'eyebrow001',
           [wear('toigo_male_suit_tie_and_jacket', '#ffffff', 1.15, gray=0.), shoe(tennis)], height=0.55, muscle=.6),
    person('build', MAN, .48, (.75, .25, 0), 'young_asian_male', ('short04', '#1d1a1c'), 'brown', 'eyebrow001',
           [wear('male_casualsuit03', '#ffffff', 1.1, gray=0.), shoe(kicks)], light=.9, height=0.52),
    person('lead', WOMAN, .54, (.1, .35, .55), 'middleage_african_female', ('bob01', '#2a1d1a'), 'brown', 'eyebrow009',
           [wear('toigo_female_double-breasted_suit', CORAL, 1.), shoe(tennis)], height=0.57),
    person('part1', WOMAN, .47, (0, .3, .7), 'young_african_female', ('punkduck_alpha7_curly', '#3a2620'), 'brownlight', 'eyebrow010',
           [wear('toigo_fisherman_sweater', SAGE, 1.), wear('toigo_wool_pants', INK), shoe(tennis)], height=0.52),
    person('part2', MAN, .47, (0, 1, 0), 'young_caucasian_male', ('short03', '#8a5a34'), 'blue', 'eyebrow002',
           [wear('namuhekam_male_polo_shirt', CORAL, 1.), wear('cortu_cargo_pants', STONE, 1.), shoe(runner)], height=0.54),
    person('part3', WOMAN, .47, (1, 0, 0), 'young_asian_female', ('braid01', '#211a1c'), 'brown', 'eyebrow011',
           [wear('toigo_fisherman_sweater', CREAM, 1.), wear('toigo_wool_pants', JEANS), shoe(kicks)], light=.9, height=0.5),
    person('guard', MAN, .6, (0, .1, .9), 'middleage_african_male', (None, '#1b1716'), 'brown', 'eyebrow004',
           [wear('namuhekam_male_polo_shirt', INK, 1.), wear('cortu_cargo_pants', INK), shoe('shoes03')], height=0.6, muscle=.8, weight=.58),
    person('photo', WOMAN, .48, (.2, .8, 0), 'young_caucasian_female', ('bob02', '#b4532f'), 'green', 'eyebrow012',
           [wear('toigo_fisherman_sweater', INK, 1.), wear('toigo_wool_pants', BUTTER, 1.), shoe(tennis), wear('spamrakuen_tbm_glasses_frames_01', '#1c1a1a', 1., rough=.3)], height=0.54),
    person('shipper', MAN, .5, (.1, .2, .7), 'young_african_male', ('elvs_braided_rows', '#241a19'), 'brown', 'eyebrow003',
           [wear('male_casualsuit01', '#ffffff', 1.3, gray=0.), shoe(kicks)], height=0.57, muscle=.65),
    person('courier', WOMAN, .46, (.3, .4, .3), 'cutoff3d_indian_female_skin', ('ponytail01', '#2b1c18'), 'brown', 'eyebrow008',
           [wear('namuhekam_male_polo_shirt', CREAM, 1.), wear('cortu_cargo_pants', CORAL), shoe(runner)], height=0.55, muscle=.65),
    person('janitor', MAN, .78, (0, 1, 0), 'old_caucasian_male', ('short01', '#c9c4bd'), 'grey', 'eyebrow005',
           [wear('male_worksuit01', MOSS, 1.), shoe(comfy)], light=.9, height=0.52, weight=.6),
    person('hermes', MAN, .47, (0, .05, .95), 'young_african_male', ('afro01', '#1f1817'), 'brown', 'eyebrow003',
           [wear('toigo_fisherman_sweater', COBALT, 1.), wear('toigo_wool_pants', STONE, 1.), shoe(tennis), wear('spamrakuen_tbm_glasses_frames_01', '#26201c', 1., rough=.3)], height=0.555),
    person('openclaw', MAN, .5, (0, 1, 0), 'toigo_light_skin_male_ginger', ('elvs_maxwell_hair', '#a3512a'), 'bluegreen', 'eyebrow002',
           [wear('male_casualsuit05', '#ffffff', 1.3, gray=0.), shoe(kicks)], height=0.565, muscle=.6),
    person('cortex', WOMAN, .5, (.45, .45, .1), 'onlytheghosts_young_eurasian_female', ('o4saken_chinesebob01', '#1e191d'), 'brown', 'eyebrow011',
           [wear('toigo_female_double-breasted_suit', '#5f47a8', 1.), shoe(tennis), wear('spamrakuen_tbm_glasses_frames_01', '#1c1a1a', 1., rough=.3)], light=.9, height=0.55),
    person('zero', MAN, .46, (.95, .05, 0), 'young_asian_male', ('short01', '#17151a'), 'brown', 'eyebrow001',
           [wear('toigo_fisherman_sweater', INK, 1.), wear('cortu_cargo_pants', '#45484f'), shoe(runner)], light=.9, height=0.535, weight=.42),
    person('chief', MAN, .6, (.05, .15, .8), 'middleage_african_male', ('short01', '#211a19'), 'brown', 'eyebrow004',
           [wear('toigo_male_double-breasted_suit', '#ffffff', 1.2, gray=0.), shoe('mindfront_shoes_oxford_male')], height=0.585, muscle=.65),
    person('scout', WOMAN, .47, (.9, .1, 0), 'young_asian_female', ('ponytail01', '#2a1e1c'), 'brown', 'eyebrow010',
           [wear('toigo_fisherman_sweater', BUTTER, 1.), wear('toigo_wool_pants', MOSS), shoe(comfy)], light=.9, height=0.52),
    person('ollama', MAN, .46, (.35, .65, 0), 'young_caucasian_male', ('short02', '#5a3a26'), 'brownlight', 'eyebrow001',
           [wear('namuhekam_male_polo_shirt', '#5b86a3', 1.), wear('cortu_cargo_pants', INK), shoe(tennis)], height=0.53),
]
