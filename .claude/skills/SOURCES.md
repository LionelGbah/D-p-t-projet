# Origine des skills

| Skills | Source | Version (commit) | Licence |
|---|---|---|---|
| social, ad-creative, ads, copywriting, offers, seo-audit, schema, sms, video, image, content-strategy, product-marketing, cro, ai-seo, pricing | https://github.com/coreyhaines31/marketingskills | 47035bbd89c1b472dc54c011189d234d68e9c234 | MIT |
| studio-script | https://github.com/Melvynx/video-agent-skills | 537c354e2429210a93b0dba8128624556362465a | MIT |
| grill-me, grilling | https://github.com/mattpocock/skills | 558baad362af1352fb24c7998d758ba15ed8d581 | MIT |
| caveman | https://github.com/JuliusBrussee/caveman | 95227c7c981aa64e97c2398cb3d704e2612fe4b7 | Apache-2.0 |
| agent-browser | https://github.com/vercel-labs/agent-browser | e8d8cd2531f4b945c2d442b23cdadad7f80d3b80 | Apache-2.0 |
| find-skills | https://github.com/vercel-labs/skills | d39719a60cc463f507bec94c362b15b2bdd08a4e | MIT |
| web-design-guidelines | https://github.com/vercel-labs/agent-skills | 18e8440f8e9eebe072fe1617bf19af957e942a97 | MIT (README) |
| canvas-design | https://github.com/anthropics/skills | 719bc4d770751e89b8937629f83a2f87bcdef070 | Apache-2.0 |
| stop-slop | https://github.com/hardikpandya/stop-slop | 8da1f030185bdfe8471220585162991eaeb970e9 | MIT |
| video-lens | https://github.com/kar2phi/video-lens | f7e56e5138e1e28fb2d7ddbe6fd279f59b27ef43 | MIT |
| video-use | https://github.com/browser-use/video-use | 43cfc566833548093455c9d4a46bd69913b7e552 | MIT |
| openverse-sfx | https://github.com/Varnan-Tech/opendirectory | caac7cda5621e289591e4e74b400e66ac72ad25b | MIT |
| earshot, real-sound | https://github.com/Leonxlnx/earshot | 613c86743cc912c1dbbbf7a8c54ac472184b5b05 | MIT |
| real-sfx | https://github.com/Clipwing/skills | edbefcbc3474869e6cc1e8a7ca583b0efd0dab7e | MIT (README) ; sons uisfx CC0 |

Modifications : dossiers `evals/` retirés ; dans `studio-script`, ligne `allowed-tools` retirée (elle pré-autorisait des commandes Perl arbitraires). Même ligne retirée dans `video-lens` (tout Bash) et `agent-browser` (toute navigation).

`real-sfx/vendor/node_modules/uisfx` (936 sons) est suivi par git malgré le `.gitignore` de la racine : ne pas le retirer, la skill en dépend.

`earshot` et `real-sound` ont besoin de l'outil Python (celui de PyPI porte le même nom mais est un autre projet) :
`pip install "earshot[listen,measure,images] @ git+https://github.com/Leonxlnx/earshot@613c86743cc912c1dbbbf7a8c54ac472184b5b05"`
