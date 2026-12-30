# Third-party notices / Avis de tiers

ConsoleDeck is under the MIT License (LICENSE). Some of its code is adapted from other projects under the MIT License; their
notices follow, as those licenses ask.

ConsoleDeck est sous licence MIT (LICENSE). Une partie de son code est adaptée d’autres projets sous licence MIT ; leurs avis
suivent, comme ces licences le demandent.

## Guided (v1.7.1)

Used for / Utilisé pour : « Volume de ce jeu » — `py_modules/consoledeck/gamevol.py` (finding a game's processes by
SteamAppId / SteamGameId and its audio streams by process id or name; changed with pactl), adapted.

MIT License

Copyright (c) 2026 Michael Palma
Copyright (c) 2026 Guided contributors (formerly Guided360)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Built into the interface / Embarqué dans l’interface (`dist/index.js`)

| Library / Bibliothèque | Version | License / Licence | Notice / Avis |
|---|---|---|---|
| [react-icons](https://github.com/react-icons/react-icons) | 5.7.0 | MIT | Copyright 2018 kamijin_fanta |
| Font Awesome Free 5 icons, through react-icons / icônes, par react-icons | 5 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Fonticons, Inc. — https://fontawesome.com. Unmodified / non modifiées. The TV icon is also in `py_modules/consoledeck/overlay.py` / L’icône de téléviseur y est aussi. |
| [@decky/api](https://github.com/SteamDeckHomebrew/loader-api) | 1.2.0 | LGPL-2.1 | Unmodified. ConsoleDeck’s sources and the build steps of the README let anyone rebuild the interface with another version. / Non modifiée. Les sources de ConsoleDeck et les étapes du README permettent de reconstruire l’interface avec une autre version. |

`@decky/ui`, React and React DOM come from Decky Loader and Steam at run time and are not in this file. / `@decky/ui`, React et
React DOM viennent de Decky Loader et de Steam à l’exécution et ne sont pas dans ce fichier.

The MIT License above also applies to react-icons, under its own copyright line. / La licence MIT ci-dessus vaut aussi pour
react-icons, avec sa propre ligne de copyright.
