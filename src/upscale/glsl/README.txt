Anime4K shaders by bloc97, https://github.com/bloc97/Anime4K
Copied without changes from the glsl directory of commit 7684e9586f8dcc738af08a1cdceb024cc184f426.

The files are under the MIT license in LICENSE. Anime4K_AutoDownscalePre_x2.glsl is the exception,
its header releases it into the public domain.

The built-in player reads the mpv directives of these files itself (MpvShaderParser) and picks the
files in Anime4KPresets. Do not edit them. A replaced or added file needs a higher
Anime4KPresets.VERSION, so that devices measure the new chains again.
