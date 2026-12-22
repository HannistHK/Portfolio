// Backdrop copies for browsers that can't refract the real backdrop (Safari, Firefox).
//
// Those browsers ignore SVG filters in `backdrop-filter`, but do apply them through `filter`. So each
// glass clones the content behind it into itself, keeps the clone aligned every frame, and refracts it.
/** Marks a glass's root element */ const GLASS_ROOT_ATTRIBUTE = 'data-vaso-root';
/** Marks a glass's layer (the element carrying the filter), which clones leave out */ const GLASS_LAYER_ATTRIBUTE = 'data-vaso';
/** Marks the WebKit copy filter's primitives, which are placed at the glass inside the frame */ const FRAME_ATTRIBUTE = 'data-vaso-frame';
/** A displacement scale in pixels, for WebKit's copy filter to convert to the frame's units */ const FRAME_SCALE_ATTRIBUTE = 'data-vaso-scale';
/** Marks the color matrix that rescales the displacement map's axes to the frame */ const FRAME_AXES_ATTRIBUTE = 'data-vaso-axes';
// Cloning a large subtree on every change costs more than the effect is worth; those glasses stay frosted.
// Only elements behind the glass count: the rest of the source is copied as empty boxes
const MAX_SOURCE_ELEMENTS = 400;
// Finding what's behind the glass reads every element's rect, so sources larger than this aren't scanned
const MAX_SCANNED_ELEMENTS = 5000;
// How far around the glass its copy reaches, as a multiple of the glass's longer side. Glass that moves past it
// (a dragged lens) is cloned again around its new place
const REGION_MARGIN = 1;
// Glass passing its own bounds (a group) can span a whole demo; reaching that far again around it would copy the page
const MAX_BOUNDS_MARGIN = 160;
// How far inside the glass's edge its copy ends, leaving the rim to the specular highlight
const RIM_INSET = 1.5;
// Room the frame leaves around the measured copy, for what paints outside boxes (shadows, outlines), and the grid it
// snaps to, so a moving glass only rewrites the filter now and then
const FRAME_PADDING = 32;
const FRAME_STEP = 64;
// WebKit runs the copy's SVG filter on the CPU, over the whole frame, every time anything in it changes. A large copy
// that changes every frame (a drifting or dragged lens over a photo) can't keep up at device resolution, so while it
// moves it's filtered at a lower one: at most this many device pixels, at no less than the lowest of these
// resolutions, back to full resolution once it rests
const MOVING_PIXEL_BUDGET = 1_000_000;
const MOVING_RESOLUTIONS = [
    1,
    0.75,
    0.5
];
// Changes this close together are motion, and this long without one is rest, in ms
const MOTION_GAP = 100;
const REST_DELAY = 250;
// Minimum time between re-clones while the source keeps changing (transitions, typing, ...)
const RECLONE_INTERVAL = 100;
// Video mirrors are drawn at device resolution, capped to keep large glasses cheap
const MAX_MIRROR_PIXEL_RATIO = 2;
// Longest a replacement clone waits for its images and videos before it's shown anyway
const MAX_READY_WAIT = 1000;
// Visibility is reported a frame late, so glass this close to the viewport keeps updating and is already
// aligned when it scrolls into view
const VISIBILITY_MARGIN = '100px';
// How often a resting copy checks the styles it copied (theme changes), and for how long after a transition starts
// it checks every frame instead, in ms
const SIGNATURE_INTERVAL = 250;
const TRANSITION_WINDOW = 1000;
// How far a glass may overhang an ancestor that still counts as its backdrop, in px
const COVER_TOLERANCE = 2;
const FOCUSABLE = 'a[href], area[href], button, input, select, textarea, iframe, summary, [tabindex], [contenteditable]';
// Inherited text styles, copied onto the clone root so it renders like the source in its new place
const INHERITED_PROPERTIES = [
    'color',
    'font-family',
    'font-size',
    'font-style',
    'font-weight',
    'font-variant',
    'line-height',
    'letter-spacing',
    'word-spacing',
    'text-align',
    'text-transform',
    'text-indent',
    'white-space',
    'direction'
];
const isTransparent = (color)=>color === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(color) || /\/\s*0\)$/.test(color);
// Glass layers hold the copies, and glass filters change with every setting; neither is backdrop content
const isGlassInternal = (node)=>!!(node instanceof Element ? node : node.parentElement)?.closest(`[${GLASS_LAYER_ATTRIBUTE}], [${GLASS_ROOT_ATTRIBUTE}] > svg`);
// Solid color behind an element, so transparent parts of the clone don't reveal the real content
function backgroundBehind(element) {
    for(let node = element.parentElement; node; node = node.parentElement){
        const color = getComputedStyle(node).backgroundColor;
        if (!isTransparent(color)) return color;
    }
    return 'white';
}
// The area a copy covers: the glass, and as far around it as the glass may move before it's cloned again
const boundsOf = (glass)=>glass.bounds?.() ?? glass.container.getBoundingClientRect();
function regionAround(glass, sourceRect) {
    const rect = boundsOf(glass);
    const margin = Math.min(Math.max(rect.width, rect.height) * REGION_MARGIN, glass.bounds ? MAX_BOUNDS_MARGIN : Infinity);
    return {
        left: rect.left - sourceRect.left - margin,
        top: rect.top - sourceRect.top - margin,
        right: rect.right - sourceRect.left + margin,
        bottom: rect.bottom - sourceRect.top + margin
    };
}
const intersects = (a, b)=>a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
const overlaps = (rect, region, sourceRect)=>rect.right - sourceRect.left > region.left && rect.left - sourceRect.left < region.right && rect.bottom - sourceRect.top > region.top && rect.top - sourceRect.top < region.bottom;
const contains = (rect, region, sourceRect)=>rect.left - sourceRect.left >= region.left && rect.right - sourceRect.left <= region.right && rect.top - sourceRect.top >= region.top && rect.bottom - sourceRect.top <= region.bottom;
// Replaced elements would load (or play) again if cloned, so their placeholders are plain boxes
const REPLACED = /^(IMG|VIDEO|AUDIO|IFRAME|OBJECT|EMBED|PICTURE|CANVAS)$/;
// Stands in for a subtree that isn't behind the glass: an empty, invisible box of the same size, so the
// content that is behind the glass keeps its place
function placeholderFor(element) {
    if (!(element instanceof HTMLElement)) return element.cloneNode(false);
    const style = getComputedStyle(element);
    const replaced = REPLACED.test(element.tagName);
    const placeholder = replaced ? document.createElement('span') : element.cloneNode(false);
    if (replaced) {
        for (const name of [
            'class',
            'style'
        ]){
            const value = element.getAttribute(name);
            if (value !== null) placeholder.setAttribute(name, value);
        }
    }
    Object.assign(placeholder.style, {
        display: style.display === 'inline' ? 'inline-block' : style.display,
        boxSizing: 'border-box',
        width: `${element.offsetWidth}px`,
        height: `${element.offsetHeight}px`,
        minWidth: '0',
        minHeight: '0',
        maxWidth: 'none',
        maxHeight: 'none',
        flex: 'none',
        visibility: 'hidden'
    });
    placeholder.removeAttribute('id');
    // Not a glass anymore, so empty glass cleanup keeps it
    placeholder.removeAttribute(GLASS_ROOT_ATTRIBUTE);
    return placeholder;
}
const zIndexOf = (style)=>style.zIndex === 'auto' ? 0 : parseInt(style.zIndex, 10) || 0;
function hasVisibleContent(element, style) {
    if (/^(IMG|VIDEO|CANVAS|SVG|PICTURE)$/i.test(element.tagName)) return true;
    if (!isTransparent(style.backgroundColor) || style.backgroundImage !== 'none') return true;
    for (const child of element.childNodes){
        if (child.nodeType === Node.TEXT_NODE && child.textContent.trim()) return true;
    }
    return false;
}
const TOO_LARGE = 'too-large';
// The copy's root, without children. <body> (or <html>) can be the backdrop when nothing nearer paints behind the
// glass, but its copy can't be another <body> placed in the page: a nested one is invalid, and browsers refuse
// aria-hidden on a <body>, so the copy and its controls stayed exposed to assistive technology (see detachClone).
// It becomes a <div> with the same attributes instead, and since rules written for the tag (`body { ... }`) no
// longer match, it carries the source's computed styles inline. detachClone and the copy's placement override
// whatever of those doesn't belong on a copy (position, offsets, size)
function cloneRoot(source) {
    if (source !== document.body && source !== document.documentElement) return source.cloneNode(false);
    const root = document.createElement('div');
    for (const { name, value } of source.attributes)root.setAttribute(name, value);
    const style = getComputedStyle(source);
    for (const property of style)root.style.setProperty(property, style.getPropertyValue(property));
    return root;
}
// Clone `source` without glass layers and without what paints above this glass. Only what lies around the
// glass is copied; the rest of the source becomes placeholders. Returns null when there is nothing left
// worth refracting, or TOO_LARGE when even that is too much to clone
function cloneBackdrop(source, glass) {
    const all = [
        source,
        ...source.querySelectorAll('*')
    ];
    if (all.length > MAX_SCANNED_ELEMENTS) return TOO_LARGE;
    // What overlaps the region, and its ancestors. Descendants can overflow their parents, so check every one
    const sourceRect = source.getBoundingClientRect();
    const region = regionAround(glass, sourceRect);
    const kept = new Set([
        source
    ]);
    for (const element of all){
        if (kept.has(element) || !overlaps(element.getBoundingClientRect(), region, sourceRect)) continue;
        for(let node = element; node && !kept.has(node); node = node.parentElement)kept.add(node);
    }
    // Build the clone from kept elements only. Glass internals and this glass are left out entirely, and inline
    // elements are copied whole, since an empty inline box would reflow the line it's on
    const clones = new Map();
    let pruned = false;
    const build = (element, whole)=>{
        const clone = element === source ? cloneRoot(source) : element.cloneNode(false);
        clones.set(element, clone);
        if (clones.size > MAX_SOURCE_ELEMENTS) return clone;
        for (const child of element.childNodes){
            if (!(child instanceof Element)) {
                clone.appendChild(child.cloneNode(false));
            } else if (child === glass.wrapper || isGlassInternal(child)) {
                continue;
            } else if (whole || kept.has(child)) {
                clone.appendChild(build(child, whole));
            } else if (child instanceof HTMLElement && getComputedStyle(child).display === 'inline') {
                clone.appendChild(build(child, true));
            } else if (child instanceof HTMLElement && /^(absolute|fixed)$/.test(getComputedStyle(child).position)) {
                // Out of flow, so leaving it out moves nothing that is behind the glass
                pruned = true;
            } else {
                clone.appendChild(placeholderFor(child));
                pruned = true;
            }
        }
        return clone;
    };
    const root = build(source, false);
    if (clones.size > MAX_SOURCE_ELEMENTS) return TOO_LARGE;
    const glassZ = zIndexOf(getComputedStyle(glass.wrapper));
    const removed = new Set();
    // Content painted above the glass, left out of the copy
    const above = [];
    const media = [];
    const loading = [];
    let hasContent = false;
    clones.forEach((cloneElement, sourceElement)=>{
        // SVG content goes through here too; it only needs what HTMLElement and SVGElement share
        const element = sourceElement;
        const clone = cloneElement;
        if (element.parentElement && removed.has(element.parentElement)) {
            removed.add(element);
            return;
        }
        const style = getComputedStyle(element);
        // Drop glass layers (and their filters) but keep a glass's own content: like in Chromium, content
        // under a glass layer is part of its backdrop
        const isGlassLayer = element.hasAttribute(GLASS_LAYER_ATTRIBUTE) || element.tagName.toLowerCase() === 'svg' && !!element.parentElement?.hasAttribute(GLASS_ROOT_ATTRIBUTE);
        // Positioned content that stacks above the glass layer isn't behind it. Its ancestors always stay
        const isAbove = style.position !== 'static' && !element.contains(glass.container) && (zIndexOf(style) > glassZ || zIndexOf(style) === glassZ && !!(glass.container.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING));
        // This glass's own content moves with it, so it gets a separate copy (see cloneOwnContent)
        if (element === glass.wrapper || isGlassLayer || isAbove || style.display === 'none') {
            if (isAbove) above.push(element);
            removed.add(element);
            clone.remove();
            return;
        }
        hasContent ||= style.visibility !== 'hidden' && hasVisibleContent(element, style);
        clone.removeAttribute('id');
        for (const [, url] of style.backgroundImage.matchAll(/url\(["']?([^"')]+)["']?\)/g)){
            loading.push(()=>{
                const image = new Image();
                image.src = url;
                return image.decode();
            });
        }
        if (element instanceof HTMLImageElement && clone instanceof HTMLImageElement) {
            loading.push(()=>clone.decode());
        } else if (element instanceof HTMLVideoElement && clone instanceof HTMLVideoElement) {
            // Mirror videos into a canvas instead of playing a second copy: a cloned video needs its own
            // decode, drifts, and is blocked by autoplay policies (Safari requires the `muted` attribute,
            // which React only sets as a property)
            const mirror = document.createElement('canvas');
            for (const name of [
                'class',
                'style'
            ]){
                const value = clone.getAttribute(name);
                if (value !== null) mirror.setAttribute(name, value);
            }
            clone.replaceWith(mirror);
            media.push({
                type: 'video',
                source: element,
                clone: mirror
            });
        } else if (element instanceof HTMLCanvasElement && clone instanceof HTMLCanvasElement) {
            media.push({
                type: 'canvas',
                source: element,
                clone
            });
        }
    });
    if (!hasContent) return null;
    // Glasses without content of their own leave empty wrappers behind; drop them, and unmark the rest
    for (const glassRoot of root.querySelectorAll(`[${GLASS_ROOT_ATTRIBUTE}]`)){
        if (!glassRoot.childElementCount && !glassRoot.textContent.trim()) glassRoot.remove();
        else glassRoot.removeAttribute(GLASS_ROOT_ATTRIBUTE);
    }
    applySourceStyles(root, source);
    detachClone(root);
    // Resolves once images have decoded and videos have a frame, so swapping clones never flashes empty
    const ready = ()=>Promise.race([
            Promise.allSettled(loading.map((load)=>load())),
            new Promise((resolve)=>setTimeout(resolve, MAX_READY_WAIT))
        ]);
    // A pruned copy only covers its region, so it has to be cloned again once the glass leaves it
    return {
        source,
        root,
        media,
        ready,
        kept,
        above,
        region: pruned ? region : undefined
    };
}
// Make a clone a static picture, placed with left/top by the copy. Drop the original's own offsets,
// transforms and animations, since its measured rect already includes them. Keep left/top positioning:
// WebKit grows filter bounding boxes by child transforms. The copy sizes it to the measured size, so drop
// size limits too: percentages in them (`max-width: 100%`) would resolve against the glass, not the source's parent
function detachClone(root) {
    Object.assign(root.style, {
        position: 'absolute',
        margin: '0',
        inset: 'auto',
        minWidth: '0',
        minHeight: '0',
        maxWidth: 'none',
        maxHeight: 'none',
        transform: 'none',
        translate: 'none',
        rotate: 'none',
        scale: 'none',
        transition: 'none',
        animation: 'none',
        boxSizing: 'border-box',
        pointerEvents: 'none'
    });
    // Not `inert`: WebKit skips painting parts of inert subtrees. Hide it from assistive technology and
    // keep its controls out of the tab order instead (pointer events are already off)
    root.setAttribute('aria-hidden', 'true');
    root.removeAttribute('id');
    for (const focusable of root.querySelectorAll(FOCUSABLE))focusable.tabIndex = -1;
}
// The glass's own content (e.g. an icon inside it) sits under the glass layer, so it's refracted too.
// It moves with the glass, so it's copied separately and positioned relative to the glass, not the page
function cloneOwnContent(glass) {
    const sourceElements = [
        ...glass.wrapper.querySelectorAll('*')
    ];
    if (sourceElements.length > MAX_SOURCE_ELEMENTS) return null;
    const root = glass.wrapper.cloneNode(true);
    const cloneElements = [
        ...root.querySelectorAll('*')
    ];
    const removed = new Set();
    sourceElements.forEach((element, i)=>{
        const clone = cloneElements[i];
        if (element.parentElement && removed.has(element.parentElement)) {
            removed.add(element);
            return;
        }
        const style = getComputedStyle(element);
        // Positioned content stacks above the glass layer (which comes first), so it isn't refracted
        // The glass's own filter <svg> is a direct child; SVGs inside its content (icons) are content
        const isFilter = element instanceof SVGSVGElement && element.parentElement === glass.wrapper;
        if (element === glass.container || isFilter || style.position !== 'static' || style.display === 'none') {
            removed.add(element);
            clone.remove();
            return;
        }
        clone.removeAttribute('id');
    });
    root.removeAttribute(GLASS_ROOT_ATTRIBUTE);
    // The glass element's own background and border paint under the glass layer too, so they're refracted
    // even when it has no content (a tinted pane)
    const style = getComputedStyle(glass.wrapper);
    const paints = isPainted(style) || [
        'Top',
        'Right',
        'Bottom',
        'Left'
    ].some((side)=>parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0);
    if (!paints && !root.childElementCount && !root.textContent.trim()) return null;
    detachClone(root);
    return root;
}
// Inherited text styles, so the clone renders like the source in its new place
function applySourceStyles(root, source) {
    const sourceStyle = getComputedStyle(source);
    for (const property of INHERITED_PROPERTIES){
        root.style.setProperty(property, sourceStyle.getPropertyValue(property));
    }
    // Computed line-height is resolved to pixels, which every descendant would then inherit as is: a large heading in
    // the clone would get the source's 24px and collapse. Copy it as a ratio so descendants scale it by their own size
    const lineHeight = parseFloat(sourceStyle.lineHeight);
    const fontSize = parseFloat(sourceStyle.fontSize);
    if (lineHeight && fontSize) root.style.lineHeight = String(lineHeight / fontSize);
}
const isPainted = (style)=>!isTransparent(style.backgroundColor) || style.backgroundImage !== 'none';
function findBackdrop(glass) {
    // A transparent ancestor may contain only another glass's icons. Stopping there
    // loses an image or video immediately behind that ancestor and fills the copy
    // with the page color instead. Prefer the nearest ancestor that paints behind the
    // glass itself or through a child (media, or a decoration like a glow); fall back
    // to the first ancestor with any content for text-only backdrops.
    const glassRect = glass.container.getBoundingClientRect();
    const paintsBehind = (child)=>child !== glass.wrapper && !isGlassInternal(child) && (/^(IMG|VIDEO|CANVAS|PICTURE)$/i.test(child.tagName) || isPainted(getComputedStyle(child))) && intersects(child.getBoundingClientRect(), glassRect);
    // Cloning scans every element of an ancestor, so only ancestors that could be the backdrop are cloned on the way
    // up; the ones passed over are cloned afterwards, nearest first, only if none could
    const passed = [];
    for(let node = glass.wrapper.parentElement; node && node !== document.documentElement; node = node.parentElement){
        // An ancestor smaller than the glass (a switch track under its bigger knob) leaves the overhang showing the
        // fill color instead of what's really there, so it has to cover the glass
        const rect = node.getBoundingClientRect();
        const covers = rect.left <= glassRect.left + COVER_TOLERANCE && rect.top <= glassRect.top + COVER_TOLERANCE && rect.right >= glassRect.right - COVER_TOLERANCE && rect.bottom >= glassRect.bottom - COVER_TOLERANCE;
        if (covers && (isPainted(getComputedStyle(node)) || [
            ...node.children
        ].some(paintsBehind))) {
            const copy = cloneBackdrop(node, glass);
            if (copy === TOO_LARGE) break;
            if (copy) return copy;
        }
        passed.push(node);
    }
    for (const node of passed){
        const copy = cloneBackdrop(node, glass);
        if (copy === TOO_LARGE) return null;
        if (copy) return copy;
    }
    return null;
}
// Where a video's frame lands in its box, following object-fit and object-position
function fitVideo(video, width, height) {
    const style = getComputedStyle(video);
    const { videoWidth, videoHeight } = video;
    let drawWidth = width;
    let drawHeight = height;
    const fit = style.objectFit;
    if (fit === 'cover' || fit === 'contain' || fit === 'scale-down' || fit === 'none') {
        const cover = Math.max(width / videoWidth, height / videoHeight);
        const contain = Math.min(width / videoWidth, height / videoHeight);
        const scale = fit === 'cover' ? cover : fit === 'contain' ? contain : fit === 'none' ? 1 : Math.min(1, contain);
        drawWidth = videoWidth * scale;
        drawHeight = videoHeight * scale;
    }
    const [x = '50%', y = '50%'] = style.objectPosition.split(/\s+/);
    const offset = (value, free)=>value.endsWith('%') ? free * parseFloat(value) / 100 : parseFloat(value) || 0;
    return {
        x: offset(x, width - drawWidth),
        y: offset(y, height - drawHeight),
        width: drawWidth,
        height: drawHeight
    };
}
function syncMedia(media) {
    for (const pair of media){
        if (pair.type === 'video') {
            const { source, clone } = pair;
            if (source.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !source.videoWidth) continue;
            const width = source.offsetWidth;
            const height = source.offsetHeight;
            const ratio = Math.min(window.devicePixelRatio || 1, MAX_MIRROR_PIXEL_RATIO);
            const pixelWidth = Math.round(width * ratio);
            const pixelHeight = Math.round(height * ratio);
            const resized = clone.width !== pixelWidth || clone.height !== pixelHeight;
            if (resized) {
                clone.width = pixelWidth;
                clone.height = pixelHeight;
            }
            // Paused videos only need redrawing when their frame or size changes
            if (!resized && pair.drawnTime === source.currentTime && source.paused) continue;
            pair.drawnTime = source.currentTime;
            const context = clone.getContext('2d');
            if (!context) continue;
            const frame = fitVideo(source, width, height);
            context.setTransform(ratio, 0, 0, ratio, 0, 0);
            context.clearRect(0, 0, width, height);
            try {
                // Cross-origin frames taint the canvas, which only blocks reading it back; it still displays
                context.drawImage(source, frame.x, frame.y, frame.width, frame.height);
            } catch  {
            // Not ready yet
            }
        } else {
            const { source, clone } = pair;
            if (clone.width !== source.width) clone.width = source.width;
            if (clone.height !== source.height) clone.height = source.height;
            try {
                clone.getContext('2d')?.drawImage(source, 0, 0);
            } catch  {
            // Tainted or not-yet-ready canvases are left blank
            }
        }
    }
}
function visualScale(element, rect) {
    // offsetWidth/Height are rounded to whole pixels, so a box within a pixel of them isn't scaled. Treating that rounding
    // as a scale zoomed the copy by a hair, enough to rewrap a line that just fit (the search demo's headline on phones)
    const unscaled = Math.abs(rect.width - element.offsetWidth) < 1 && Math.abs(rect.height - element.offsetHeight) < 1;
    const boxScale = unscaled ? 1 : Math.sqrt(rect.width / (element.offsetWidth || 1) * (rect.height / (element.offsetHeight || 1))) || 1;
    if (typeof DOMMatrixReadOnly === 'undefined') return boxScale;
    let scale = 1;
    let transformed = false;
    for(let node = element; node; node = node.parentElement){
        const transform = getComputedStyle(node).transform;
        if (transform === 'none') continue;
        const matrix = new DOMMatrixReadOnly(transform);
        const planar = Math.abs(matrix.m13) < 1e-6 && Math.abs(matrix.m14) < 1e-6 && Math.abs(matrix.m23) < 1e-6 && Math.abs(matrix.m24) < 1e-6 && Math.abs(matrix.m31) < 1e-6 && Math.abs(matrix.m32) < 1e-6 && Math.abs(matrix.m34) < 1e-6 && Math.abs(matrix.m43) < 1e-6 && Math.abs(matrix.m33 - 1) < 1e-6 && Math.abs(matrix.m44 - 1) < 1e-6;
        if (!planar) return boxScale;
        scale *= Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c));
        transformed = true;
    }
    return transformed && scale > 0 ? scale : boxScale;
}
function extentOf(root, scale) {
    const base = root.getBoundingClientRect();
    let left = 0;
    let top = 0;
    let right = base.width;
    let bottom = base.height;
    for (const element of root.querySelectorAll('*')){
        const rect = element.getBoundingClientRect();
        if (!rect.width && !rect.height) continue;
        left = Math.min(left, rect.left - base.left);
        top = Math.min(top, rect.top - base.top);
        right = Math.max(right, rect.right - base.left);
        bottom = Math.max(bottom, rect.bottom - base.top);
    }
    return {
        left: left / scale,
        top: top / scale,
        right: right / scale,
        bottom: bottom / scale
    };
}
function createBackdropCopy(glass) {
    // The visible clone, and a newer one waiting for its images and videos before replacing it
    let active = null;
    let pending = null;
    let observer = null;
    let domChanged = true;
    let stylesChanged = false;
    let lastBuild = -Infinity;
    let signature = '';
    let appliedClipPath = '';
    // What the copy was last aligned to, and whether it has to be aligned again regardless
    let placedKey = '';
    let placeDirty = true;
    let lastSignatureCheck = -Infinity;
    // Copy of the glass's own content, painted above the backdrop copy
    let own = null;
    let ownApplied = '';
    const withOwn = glass.ownContent !== false;
    let ownChanged = withOwn;
    let lastOwnBuild = -Infinity;
    let ownOffset = {
        x: 0,
        y: 0
    };
    let ownExtent;
    // WebKit sizes objectBoundingBox filters by the element and all of its positioned descendants, even ones the element
    // clips, and the copy always overflows the glass. An invisible frame around the whole copy pins that size down, and
    // the filter is written relative to it (see applyFrame)
    const frame = glass.filter ? document.createElement('span') : null;
    if (frame) {
        frame.style.cssText = 'position:absolute;pointer-events:none';
        glass.layer.prepend(frame);
    }
    let appliedFrame = '';
    // Lowered resolution while a large copy moves (see MOVING_PIXEL_BUDGET), and what tells motion from rest
    let resolution = 1;
    let framePixels = 0;
    let lastChange = -Infinity;
    let moving = false;
    // React rewrites the filter when the glass's settings change, which needs converting again
    const filterObserver = new MutationObserver(()=>appliedFrame = '');
    if (glass.filter) {
        filterObserver.observe(glass.filter, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: [
                FRAME_SCALE_ATTRIBUTE,
                'href'
            ]
        });
    }
    const ownObserver = new MutationObserver((records)=>{
        // Restyling or moving the glass itself doesn't change its content
        ownChanged ||= records.some((record)=>!isGlassInternal(record.target) && !(record.type === 'attributes' && record.target === glass.wrapper));
    });
    if (withOwn) ownObserver.observe(glass.wrapper, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true
    });
    // A pruned copy doesn't depend on elements it left out that are still away from the glass, such as
    // animations elsewhere on the page. Anything that moves into the region is checked by its new rect
    const outsideCopy = (target)=>{
        const element = target instanceof Element ? target : target.parentElement;
        if (!active?.region || !element || active.kept.has(element)) return false;
        return !overlaps(element.getBoundingClientRect(), active.region, active.source.getBoundingClientRect());
    };
    const observe = (source)=>{
        observer?.disconnect();
        observer = new MutationObserver((records)=>{
            for (const record of records){
                // Ignore glass internals (including this copy), this glass and its content (copied separately),
                // and attribute changes on ancestors that only move this glass
                if (isGlassInternal(record.target) || glass.wrapper.contains(record.target)) continue;
                if (record.type === 'attributes' && record.target.contains(glass.wrapper)) continue;
                if (outsideCopy(record.target)) continue;
                // Content above the glass isn't in the copy, so restyling or animating it (a cursor, a tooltip) changes nothing.
                // A class change may move it under the glass, so that still counts
                if (record.attributeName !== 'class' && active?.above.some((element)=>element.contains(record.target))) continue;
                domChanged = true;
                return;
            }
        });
        observer.observe(source, {
            subtree: true,
            childList: true,
            attributes: true,
            characterData: true
        });
    };
    // Off-screen glass can't be seen, so it skips re-cloning and aligning until it comes back near the viewport.
    // Changes in the meantime stay flagged and are applied on its first visible frame
    let visible = true;
    const visibilityObserver = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry])=>{
        visible = entry.isIntersecting;
        placeDirty = true;
    }, {
        rootMargin: VISIBILITY_MARGIN
    });
    visibilityObserver?.observe(glass.container);
    const dispose = ()=>{
        observer?.disconnect();
        observer = null;
        ownObserver.disconnect();
        moveObserver.disconnect();
        filterObserver.disconnect();
        visibilityObserver?.disconnect();
        frame?.remove();
        moving = false;
        applyResolution();
        active?.root.remove();
        pending?.root.remove();
        own?.remove();
        active = pending = own = null;
    };
    const build = (now)=>{
        placeDirty = true;
        const rebuild = domChanged;
        domChanged = stylesChanged = false;
        lastBuild = now;
        const found = findBackdrop(glass);
        if (!found) {
            dispose();
            return;
        }
        // Only styles changed and the same element is still the backdrop: the clone shares the document's
        // stylesheets, so refreshing the copied inherited styles is enough
        if (!rebuild && active && found.source === active.source) {
            applySourceStyles(active.root, active.source);
            return;
        }
        if (found.source !== active?.source) observe(found.source);
        if (!active) {
            active = found;
            glass.layer.insertBefore(found.root, own);
            return;
        }
        // Keep showing the current clone until the new one has loaded, underneath it
        pending?.root.remove();
        pending = found;
        glass.layer.insertBefore(found.root, active.root);
        found.ready().then(()=>{
            // Loaded images and videos can change its layout
            found.extent = undefined;
            placeDirty = true;
            if (pending !== found) return;
            active?.root.remove();
            active = found;
            pending = null;
        });
    };
    const align = (clone, containerRect, scale)=>{
        const sourceRect = clone.source.getBoundingClientRect();
        // The backdrop behind a scaled glass isn't scaled, but the copy inside it is: undo that with zoom.
        // Zoom, not a transform: WebKit grows filter bounding boxes by child transforms. A zoomed element's
        // own lengths are in its zoomed units, so offsets are given in screen pixels divided by the zoom
        const zoom = 1 / scale;
        const x = (sourceRect.left - containerRect.left) / scale / zoom;
        const y = (sourceRect.top - containerRect.top) / scale / zoom;
        const size = `${clone.source.offsetWidth},${clone.source.offsetHeight},${zoom}`;
        const next = `${x},${y},${size}`;
        if (next === clone.applied) return false;
        if (!clone.applied?.endsWith(size)) clone.extent = undefined;
        clone.applied = next;
        clone.offset = {
            x: x * zoom,
            y: y * zoom
        };
        Object.assign(clone.root.style, {
            left: `${x}px`,
            top: `${y}px`,
            width: `${clone.source.offsetWidth}px`,
            height: `${clone.source.offsetHeight}px`,
            zoom: zoom === 1 ? '' : String(zoom)
        });
        return true;
    };
    const buildOwn = (now)=>{
        ownChanged = false;
        placeDirty = true;
        lastOwnBuild = now;
        own?.remove();
        own = cloneOwnContent(glass);
        ownApplied = '';
        ownExtent = undefined;
        if (own) glass.layer.appendChild(own);
    };
    // Lines the copies up with the glass and rounds the filtered output
    const place = ()=>{
        if (!active) return;
        const containerRect = glass.container.getBoundingClientRect();
        const width = glass.container.offsetWidth;
        const height = glass.container.offsetHeight;
        const scale = visualScale(glass.container, containerRect);
        // Round the filtered output itself (clip-path applies after filter). Safari stops clipping a child to
        // its parent's rounded overflow once the child is composited (e.g. while dragging), which showed the
        // copy's square corners. Read the radius live, since it may come from CSS. Stop short of the rim: refraction
        // spikes in its last pixel, which samples the far side of the glass and showed as a colored ring, and with
        // Chromium's backdrop the specular rim is drawn over that pixel anyway, so let it show through here too
        const radius = Math.min(parseFloat(getComputedStyle(glass.container).borderTopLeftRadius) || 0, width / 2, height / 2);
        const clipPath = `inset(${RIM_INSET}px round ${Math.max(0, radius - RIM_INSET)}px)`;
        if (clipPath !== appliedClipPath) glass.layer.style.clipPath = appliedClipPath = clipPath;
        // Glass that moved past what its pruned copy covers needs a copy around its new place
        if (active.region && !contains(glass.bounds ? boundsOf(glass) : containerRect, active.region, active.source.getBoundingClientRect())) {
            domChanged = true;
        }
        let changed = align(active, containerRect, scale);
        if (own) {
            const wrapperRect = glass.wrapper.getBoundingClientRect();
            const x = (wrapperRect.left - containerRect.left) / scale;
            const y = (wrapperRect.top - containerRect.top) / scale;
            const next = `${x},${y},${glass.wrapper.offsetWidth},${glass.wrapper.offsetHeight}`;
            if (next !== ownApplied) {
                changed = true;
                ownApplied = next;
                ownOffset = {
                    x,
                    y
                };
                ownExtent = undefined;
                Object.assign(own.style, {
                    left: `${x}px`,
                    top: `${y}px`,
                    width: `${glass.wrapper.offsetWidth}px`,
                    height: `${glass.wrapper.offsetHeight}px`
                });
            }
        }
        if (pending) align(pending, containerRect, scale);
        if (applyFrame(width, height, scale)) changed = true;
        if (changed) noteChange(scale);
    };
    // Two changes in a row make a moving copy, which a large one follows at a lower resolution until it rests
    const noteChange = (scale)=>{
        if (!frame) return;
        const now = performance.now();
        moving = now - lastChange < MOTION_GAP;
        lastChange = now;
        if (moving) applyResolution(scale);
    };
    // Lays the filtered layer out at a fraction of its size and scales it back up, so WebKit filters fewer pixels.
    // Everything inside is placed in the layer's own pixels, so the copy, frame and filter line up the same either way
    const applyResolution = (scale = 1)=>{
        let next = 1;
        if (moving) {
            const pixels = framePixels * (window.devicePixelRatio || 1) ** 2 * scale ** 2;
            next = MOVING_RESOLUTIONS.find((level)=>pixels * level ** 2 <= MOVING_PIXEL_BUDGET) ?? MOVING_RESOLUTIONS[MOVING_RESOLUTIONS.length - 1];
        }
        if (next === resolution) return;
        resolution = next;
        Object.assign(glass.layer.style, {
            zoom: next === 1 ? '' : String(next),
            transformOrigin: next === 1 ? '' : '0 0',
            transform: next === 1 ? '' : `scale(${1 / next})`
        });
    };
    // Sizes the frame to the copy and writes the filter in fractions of it: each primitive covers the glass's part of
    // the frame, the map's axes are rescaled for the frame's aspect ratio, and pixel scales become frame units
    const applyFrame = (width, height, scale)=>{
        if (!frame || !glass.filter) return false;
        let left = 0;
        let top = 0;
        let right = width;
        let bottom = height;
        const include = (offset, extent)=>{
            left = Math.min(left, offset.x + extent.left);
            top = Math.min(top, offset.y + extent.top);
            right = Math.max(right, offset.x + extent.right);
            bottom = Math.max(bottom, offset.y + extent.bottom);
        };
        for (const clone of [
            active,
            pending
        ]){
            if (clone?.offset) include(clone.offset, clone.extent ??= extentOf(clone.root, scale));
        }
        if (own) include(ownOffset, ownExtent ??= extentOf(own, scale));
        left = Math.floor((left - FRAME_PADDING) / FRAME_STEP) * FRAME_STEP;
        top = Math.floor((top - FRAME_PADDING) / FRAME_STEP) * FRAME_STEP;
        right = width + Math.ceil((right - width + FRAME_PADDING) / FRAME_STEP) * FRAME_STEP;
        bottom = height + Math.ceil((bottom - height + FRAME_PADDING) / FRAME_STEP) * FRAME_STEP;
        const area = glass.area?.() ?? {
            x: 0,
            y: 0,
            width,
            height
        };
        const next = `${left},${top},${right},${bottom},${width},${height},${area.x},${area.y},${area.width},${area.height}`;
        if (next === appliedFrame) return false;
        appliedFrame = next;
        const frameWidth = right - left;
        const frameHeight = bottom - top;
        framePixels = frameWidth * frameHeight;
        Object.assign(frame.style, {
            left: `${left}px`,
            top: `${top}px`,
            width: `${frameWidth}px`,
            height: `${frameHeight}px`
        });
        for (const primitive of glass.filter.querySelectorAll(`[${FRAME_ATTRIBUTE}]`)){
            primitive.setAttribute('x', String((area.x - left) / frameWidth));
            primitive.setAttribute('y', String((area.y - top) / frameHeight));
            primitive.setAttribute('width', String(area.width / frameWidth));
            primitive.setAttribute('height', String(area.height / frameHeight));
        }
        // Displacement in frame units multiplies x by the frame's width and y by its height. Scaling both channels to the
        // shorter side keeps the refraction isotropic, so one scale, in units of that side, serves both axes
        const shorter = Math.min(frameWidth, frameHeight);
        const sx = shorter / frameWidth;
        const sy = shorter / frameHeight;
        glass.filter.querySelector(`[${FRAME_AXES_ATTRIBUTE}]`)?.setAttribute('values', `${sx} 0 0 0 ${(1 - sx) / 2}  0 ${sy} 0 0 ${(1 - sy) / 2}  0 0 1 0 0  0 0 0 1 0`);
        for (const map of glass.filter.querySelectorAll(`[${FRAME_SCALE_ATTRIBUTE}]`)){
            map.setAttribute('scale', String(Number(map.getAttribute(FRAME_SCALE_ATTRIBUTE)) / shorter));
        }
        return true;
    };
    // Scripts often move glass after the shared frame callback has already aligned it (React commits pointer
    // moves in a later task, physics run their own frame loops), so the browser would paint one frame with the
    // copy where the glass used to be. Mutation callbacks run before that paint, so align again from there
    const moveObserver = new MutationObserver(()=>{
        if (glass.container.isConnected && visible) place();
    });
    for(let node = glass.wrapper; node && node !== document.body; node = node.parentElement){
        moveObserver.observe(node, {
            attributes: true,
            attributeFilter: [
                'style',
                'class'
            ]
        });
    }
    const update = (now)=>{
        if (!glass.container.isConnected || !visible) return;
        if ((domChanged || stylesChanged) && now - lastBuild >= RECLONE_INTERVAL) build(now);
        if (ownChanged && now - lastOwnBuild >= RECLONE_INTERVAL) buildOwn(now);
        if (!active) return;
        // Theme or inherited style changes don't mutate the source subtree, so watch the values the clone
        // copied. The clone shares the page's stylesheets, so refreshing those values is all it needs. Reading
        // them walks the ancestors' computed styles, so it runs every frame only while a transition may be
        // changing them, and a few times a second otherwise
        const transitioning = now - lastTransition < TRANSITION_WINDOW && !!lastTransitionTarget?.contains(active.source);
        if (placeDirty || transitioning || now - lastSignatureCheck >= SIGNATURE_INTERVAL) {
            lastSignatureCheck = now;
            const sourceStyle = getComputedStyle(active.source);
            const background = backgroundBehind(active.source);
            const nextSignature = `${sourceStyle.color}|${sourceStyle.fontSize}|${background}`;
            if (nextSignature !== signature) {
                signature = nextSignature;
                glass.layer.style.backgroundColor = background;
                applySourceStyles(active.root, active.source);
            }
        }
        // Most frames nothing has moved, which the two rects tell; aligning reads styles and walks ancestors, so
        // it only runs when one of them changed or the copy did. Restyles of the glass's ancestors align at once
        // through moveObserver, and a group that changes its filter calls refresh()
        const c = glass.container.getBoundingClientRect();
        const r = active.source.getBoundingClientRect();
        const key = `${c.left},${c.top},${c.width},${c.height},${r.left},${r.top},${r.width},${r.height}`;
        if (placeDirty || key !== placedKey) {
            placeDirty = false;
            placedKey = key;
            place();
        }
        syncMedia(active.media);
        if (pending) syncMedia(pending.media);
        if (moving && performance.now() - lastChange > REST_DELAY) {
            moving = false;
            applyResolution();
        }
    };
    // Style changes can reveal backgrounds (or hide them) without touching the DOM, so re-pick the source
    const invalidate = ()=>{
        stylesChanged = true;
    };
    // Re-aligns right away, for a glass that just changed its filter
    const refresh = ()=>{
        if (glass.container.isConnected && visible) place();
    };
    return {
        update,
        dispose,
        invalidate,
        refresh
    };
}
// One animation loop for every glass with a copy
const copies = new Set();
let frame = 0;
let stylesObserver = null;
function tick(now) {
    for (const copy of copies)copy.update(now);
    frame = copies.size ? requestAnimationFrame(tick) : 0;
}
const invalidateAll = ()=>copies.forEach((copy)=>copy.invalidate());
// Stylesheets that arrive late (lazy CSS, runtime CSS-in-JS, dev servers) change which ancestors paint
// something, so every copy re-picks its source when <head> changes and once the page has loaded
// When a CSS transition last started anywhere on the page: copies follow the styles they copied closely meanwhile
// Only transitions on the source or above it can change what a copy inherits (a theme switch), so the element counts
let lastTransition = -Infinity;
let lastTransitionTarget = null;
const onTransition = (event)=>{
    lastTransition = performance.now();
    lastTransitionTarget = event.target instanceof Element ? event.target : null;
};
function watchStyles() {
    if (stylesObserver) return;
    document.addEventListener('transitionrun', onTransition, true);
    stylesObserver = new MutationObserver(invalidateAll);
    stylesObserver.observe(document.head, {
        childList: true,
        subtree: true,
        characterData: true
    });
    if (document.readyState !== 'complete') window.addEventListener('load', invalidateAll, {
        once: true
    });
    document.fonts?.ready.then(invalidateAll);
}
/** Starts cloning and aligning the backdrop of a glass. Returns a cleanup function, which also has `refresh()` to
 * re-align the copy and its filter at once */ function attachBackdropCopy(glass) {
    const copy = createBackdropCopy(glass);
    copies.add(copy);
    watchStyles();
    if (!frame) frame = requestAnimationFrame(tick);
    return Object.assign(()=>{
        copies.delete(copy);
        copy.dispose();
        glass.layer.style.backgroundColor = '';
        glass.layer.style.clipPath = '';
        if (!copies.size) {
            stylesObserver?.disconnect();
            stylesObserver = null;
            document.removeEventListener('transitionrun', onTransition, true);
        }
    }, {
        refresh: copy.refresh
    });
}

// The optics behind every glass: the refraction profile of the bezel, the displacement maps drawn from it, the
// spectrum used for dispersion and the specular rim. No DOM beyond an offscreen canvas, no framework.
// Index of refraction of the simulated glass
const IOR = 1.5;
// Portion of the shorter side (per half) that is curved bezel; the rest is a flat top
const BEZEL_RATIO = 0.6;
// Displacement maps are smooth, so they can be rendered at a reduced resolution
const MAX_MAP_PIXELS = 160_000;
// Size changes closer together than this count as one continuous resize. While resizing, the last displacement map
// is stretched to the new size instead of drawing a new one, and a sharp map is drawn once the size settles
const RESIZE_SETTLE_MS = 100;
// Peak displacement at the rim, as a fraction of the bezel width per unit of depth
const REFRACTION = 0.35;
// Spread between the least and most refracted wavelengths, as a fraction of the bezel width
const DISPERSION = 0.5;
// Resolves `outset` (and the deprecated `px`/`py`) into the four sides
function resolveOutset(outset, px = 0, py = 0) {
    if (typeof outset === 'number') return {
        top: outset,
        right: outset,
        bottom: outset,
        left: outset
    };
    const x = outset?.x ?? px;
    const y = outset?.y ?? py;
    return {
        top: outset?.top ?? y,
        right: outset?.right ?? x,
        bottom: outset?.bottom ?? y,
        left: outset?.left ?? x
    };
}
// Refraction profile across the bezel, sampled from the rim (t = 0) to the flat top (t = 1).
// The surface is a convex squircle h(t) = (1 - (1 - t)^4)^(1/4). For each point we compute
// how far a vertical ray bends when entering the glass (Snell's law), normalized to [0, 1].
const PROFILE_SAMPLES = 256;
const refractionProfile = (()=>{
    const profile = new Float32Array(PROFILE_SAMPLES);
    let max = 0;
    for(let i = 0; i < PROFILE_SAMPLES; i++){
        const u = 1 - i / (PROFILE_SAMPLES - 1);
        const slope = u * u * u / Math.pow(Math.max(1 - u * u * u * u, 1e-9), 0.75);
        const incident = Math.atan(slope);
        const refracted = Math.asin(Math.sin(incident) / IOR);
        const offset = Math.tan(incident - refracted);
        profile[i] = offset;
        max = Math.max(max, offset);
    }
    for(let i = 0; i < PROFILE_SAMPLES; i++)profile[i] /= max;
    return profile;
})();
function sampleProfile(t) {
    const f = Math.min(Math.max(t, 0), 1) * (PROFILE_SAMPLES - 1);
    const i = Math.floor(f);
    const next = refractionProfile[Math.min(i + 1, PROFILE_SAMPLES - 1)];
    return refractionProfile[i] + (next - refractionProfile[i]) * (f - i);
}
// Encodes a unit displacement field for a rounded rectangle into the R/G channels.
// The field is independent of depth, so depth changes only update the filter scale.
const mapCache = new Map();
let mapCanvas;
function getDisplacementMap(width, height, radius, bezel, cachedOnly = false) {
    const res = Math.min(1, Math.sqrt(MAX_MAP_PIXELS / (width * height)));
    const w = Math.max(1, Math.round(width * res));
    const h = Math.max(1, Math.round(height * res));
    const key = `${w}:${h}:${radius}:${bezel}`;
    const cached = mapCache.get(key);
    if (cached) {
        // Refresh recency for LRU eviction
        mapCache.delete(key);
        mapCache.set(key, cached);
        return cached;
    }
    if (cachedOnly) return null;
    mapCanvas ??= document.createElement('canvas');
    mapCanvas.width = w;
    mapCanvas.height = h;
    const context = mapCanvas.getContext('2d');
    if (!context) return '';
    const image = context.createImageData(w, h);
    fillRoundRectMap(image.data, w, h, res, width, height, radius, bezel);
    context.putImageData(image, 0, 0);
    const url = mapCanvas.toDataURL();
    if (mapCache.size >= 32) {
        mapCache.delete(mapCache.keys().next().value);
    }
    mapCache.set(key, url);
    return url;
}
// Writes a rounded rectangle's displacement field into RGBA `data` (w × h cells at `res` cells per px)
function fillRoundRectMap(data, w, h, res, width, height, radius, bezel, effect) {
    const halfW = width / 2;
    const halfH = height / 2;
    // Round the lens at least as much as the bezel so the displacement field has no seams
    const r = Math.min(Math.max(radius, bezel), halfW, halfH);
    const extra = {
        x: 0,
        y: 0
    };
    for(let y = 0; y < h; y++){
        const cy = (y + 0.5) / res - halfH;
        for(let x = 0; x < w; x++){
            const cx = (x + 0.5) / res - halfW;
            const qx = Math.abs(cx) - (halfW - r);
            const qy = Math.abs(cy) - (halfH - r);
            // Distance from the edge and the outward normal of the rounded rectangle
            let distance;
            let nx = 0;
            let ny = 0;
            if (qx > 0 && qy > 0) {
                const len = Math.sqrt(qx * qx + qy * qy);
                distance = r - len;
                nx = qx / len;
                ny = qy / len;
            } else if (qx > qy) {
                distance = r - qx;
                nx = 1;
            } else {
                distance = r - qy;
                ny = 1;
            }
            let dx = 0;
            let dy = 0;
            if (distance < bezel) {
                // Light bends toward the center of a convex lens, so sample inward
                const magnitude = sampleProfile(distance / bezel);
                dx = -Math.sign(cx) * nx * magnitude;
                dy = -Math.sign(cy) * ny * magnitude;
            }
            if (effect) {
                extra.x = extra.y = 0;
                effect(cx + halfW, cy + halfH, distance, extra);
                dx = Math.max(-1, Math.min(1, dx + extra.x));
                dy = Math.max(-1, Math.min(1, dy + extra.y));
            }
            const i = (y * w + x) * 4;
            data[i] = 128 + dx * 127;
            data[i + 1] = 128 + dy * 127;
            data[i + 2] = 128;
            data[i + 3] = 255;
        }
    }
}
// Live maps change every frame of an interaction, so they're drawn coarser than the cached ones
const MAX_LIVE_MAP_PIXELS = 40_000;
let liveCanvas;
/** A one-off map with `effect` added on top of the rounded rectangle (ripples, a press), never cached */ function drawLiveMap(width, height, radius, bezel, effect) {
    const res = Math.min(1, Math.sqrt(MAX_LIVE_MAP_PIXELS / (width * height)));
    const w = Math.max(1, Math.round(width * res));
    const h = Math.max(1, Math.round(height * res));
    liveCanvas ??= document.createElement('canvas');
    liveCanvas.width = w;
    liveCanvas.height = h;
    const context = liveCanvas.getContext('2d');
    if (!context) return '';
    const image = context.createImageData(w, h);
    fillRoundRectMap(image.data, w, h, res, width, height, radius, bezel, effect);
    context.putImageData(image, 0, 0);
    return liveCanvas.toDataURL();
}
function createSpecularShadow(specular, angle) {
    const outer = '0 4px 12px rgba(0, 0, 0, 0.18)';
    if (specular === false || specular <= 0) return outer;
    const a = Math.min(specular, 1);
    // The bright edge faces the light. Without an angle the light sits at the top left, as it always has
    let bx = 1.5;
    let by = 1.5;
    if (angle !== undefined) {
        const rad = angle * Math.PI / 180;
        bx = -Math.sin(rad) * 2.12;
        by = Math.cos(rad) * 2.12;
    }
    const round = (n)=>Math.round(n * 100) / 100;
    return [
        `inset 0 0 0 0.5px rgba(255, 255, 255, ${0.5 * a})`,
        `inset ${round(bx)}px ${round(by)}px 1px -1px rgba(255, 255, 255, ${a})`,
        `inset ${round(-bx)}px ${round(-by)}px 1px -1px rgba(255, 255, 255, ${0.6 * a})`,
        outer
    ].join(', ');
}
// Spectral dispersion: the backdrop is refracted several times, each sample standing in for a
// band of wavelengths. Red bends the least and violet the most, like light through a prism.
// Every channel's weights sum to 1 across the samples so undispersed areas stay neutral.
const MAX_SPECTRUM_SAMPLES = 9;
// Refracting a backdrop copy runs on the CPU in Safari, so keep the spectrum cheap there
const MAX_COPY_SPECTRUM_SAMPLES = 3;
// Maximum pixels between two neighboring samples before the bands show as separate ghosts
const SPECTRUM_STEP = 1.25;
// The widest gap between the copy's bands. Wider than SPECTRUM_STEP, since a softer spectrum still reads as
// dispersion, but narrow enough that the bands don't come apart
const MAX_COPY_SPECTRUM_STEP = 2.5;
// Glass whose shorter side is below this many pixels renders at most SMALL_GLASS_SPECTRUM_SAMPLES bands
const SMALL_GLASS_SIZE = 80;
const SMALL_GLASS_SPECTRUM_SAMPLES = 5;
const spectrumCache = new Map();
function getSpectrum(samples) {
    let matrices = spectrumCache.get(samples);
    if (matrices) return matrices;
    // Hue centers along the spectrum, from least (0) to most (1) refracted
    const centers = [
        0,
        0.5,
        1
    ];
    const weights = centers.map((center)=>{
        const channel = Array.from({
            length: samples
        }, (_, i)=>{
            const d = i / (samples - 1) - center;
            return Math.exp(-d * d / (2 * 0.3 * 0.3));
        });
        const sum = channel.reduce((a, b)=>a + b, 0);
        return channel.map((w)=>w / sum);
    });
    matrices = Array.from({
        length: samples
    }, (_, i)=>{
        const [r, g, b] = weights.map((channel)=>channel[i].toFixed(4));
        return `${r} 0 0 0 0  0 ${g} 0 0 0  0 0 ${b} 0 0  0 0 0 1 0`;
    });
    spectrumCache.set(samples, matrices);
    return matrices;
}

// The SVG filter behind every glass, shared by a single glass (glass.ts) and a group (group.ts): it refracts what's
// behind it through a displacement map, splits the refraction into spectral bands for dispersion, and in Safari and
// Firefox works on a copy of the backdrop instead of the backdrop itself. A glass only decides its shape (the map) and
// its strength; everything that depends on the browser lives here.
const SVG_NS = 'http://www.w3.org/2000/svg';
/**
 * How far apart the red and violet images sit at the rim, in px, and the color matrices of the bands that cover it.
 * Flat glass doesn't refract, so dispersion fades out as depth approaches zero. Small glass has a narrow rim where
 * extra bands are indistinguishable, and each band is a full displacement pass. A copy gets fewer bands, which can't
 * cover a wide spread without splitting into colored ghosts of every edge, so its spread is narrowed to what they
 * blend smoothly
 */ function dispersionBands(options) {
    const { bezel, depth, dispersion, shorterSide, copy } = options;
    const maxSamples = Math.min(copy ? MAX_COPY_SPECTRUM_SAMPLES : MAX_SPECTRUM_SAMPLES, shorterSide < SMALL_GLASS_SIZE ? SMALL_GLASS_SPECTRUM_SAMPLES : Infinity);
    const fullSpread = dispersion ? Math.max(dispersion, 0) * bezel * DISPERSION * Math.min(1, Math.abs(depth) * 4) : 0;
    const spread = copy ? Math.min(fullSpread, (maxSamples - 1) * MAX_COPY_SPECTRUM_STEP) : fullSpread;
    const spectrum = spread > 0.5 ? getSpectrum(Math.min(maxSamples, Math.max(3, Math.ceil(spread / SPECTRUM_STEP) + 1))) : null;
    return {
        spread,
        spectrum
    };
}
/** The primitives of a refraction filter, see RefractionOptions */ function refractionPrimitives(options) {
    const { framed, map, scale, spread, spectrum, blur, mask } = options;
    const inFrame = framed ? {
        [FRAME_ATTRIBUTE]: ''
    } : {};
    const scaleOf = (px)=>framed ? {
            [FRAME_SCALE_ATTRIBUTE]: px
        } : {
            scale: px
        };
    const source = blur === undefined ? 'SourceGraphic' : 'source';
    const out = framed ? [
        [
            'feImage',
            {
                ...inFrame,
                ...map,
                preserveAspectRatio: 'none',
                result: 'rawMap'
            }
        ],
        // Rescales the map's axes for a frame of another aspect ratio than the glass's
        [
            'feColorMatrix',
            {
                ...inFrame,
                [FRAME_AXES_ATTRIBUTE]: '',
                in: 'rawMap',
                type: 'matrix',
                result: 'map'
            }
        ]
    ] : [
        [
            'feImage',
            {
                ...map,
                preserveAspectRatio: 'none',
                result: 'map'
            }
        ]
    ];
    if (mask) {
        // Coverage lives in the map's blue channel; it becomes the alpha that cuts out the shape
        out.push([
            'feColorMatrix',
            {
                ...inFrame,
                in: 'map',
                type: 'matrix',
                values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 1 0 0',
                result: 'mask'
            }
        ]);
    }
    if (blur !== undefined) out.push([
        'feGaussianBlur',
        {
            ...inFrame,
            in: 'SourceGraphic',
            stdDeviation: blur,
            result: 'source'
        }
    ]);
    const displace = (px, result)=>[
            'feDisplacementMap',
            {
                ...inFrame,
                ...scaleOf(px),
                in: source,
                in2: 'map',
                xChannelSelector: 'R',
                yChannelSelector: 'G',
                result
            }
        ];
    if (spectrum) {
        spectrum.forEach((matrix, i)=>{
            out.push(displace(scale + spread * (i / (spectrum.length - 1) - 0.5) * 2, `displaced${i}`));
            out.push([
                'feColorMatrix',
                {
                    ...inFrame,
                    in: `displaced${i}`,
                    type: 'matrix',
                    values: matrix,
                    result: `band${i}`
                }
            ]);
            if (i > 0) {
                const result = i === spectrum.length - 1 ? 'refracted' : `spectrum${i}`;
                out.push([
                    'feComposite',
                    {
                        ...inFrame,
                        in: i === 1 ? 'band0' : `spectrum${i - 1}`,
                        in2: `band${i}`,
                        operator: 'lighter',
                        result
                    }
                ]);
            }
        });
    } else {
        out.push(displace(scale, 'refracted'));
    }
    if (mask) out.push([
        'feComposite',
        {
            ...inFrame,
            in: 'refracted',
            in2: 'mask',
            operator: 'in'
        }
    ]);
    return out;
}
/** The filter's own region and units: a whole frame when framed, otherwise the given box in user space */ function filterRegion(framed, box) {
    return {
        filterUnits: framed ? 'objectBoundingBox' : 'userSpaceOnUse',
        primitiveUnits: framed ? 'objectBoundingBox' : 'userSpaceOnUse',
        'color-interpolation-filters': 'sRGB',
        ...framed ? {
            x: 0,
            y: 0,
            width: 1,
            height: 1
        } : box
    };
}
/** A hidden <svg> holding one <filter id={id}> */ function createFilter(id) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    Object.assign(svg.style, {
        position: 'fixed',
        top: '0',
        left: '0',
        pointerEvents: 'none'
    });
    const filter = document.createElementNS(SVG_NS, 'filter');
    filter.setAttribute('id', id);
    svg.appendChild(document.createElementNS(SVG_NS, 'defs')).appendChild(filter);
    return {
        svg,
        filter
    };
}
/**
 * Writes `next` into `filter`, patching the existing primitives in place when the structure is the same. Framed
 * primitives are positioned by backdrop-copy.ts, and rebuilding them on every animated change would drop those
 * positions for a frame. `previous` is what the last call wrote, so attributes it set that `next` drops are removed;
 * attributes neither wrote (those positions) are left alone. Returns `next`, to pass as `previous` next time
 */ function patchFilter(filter, next, previous) {
    const elements = Array.from(filter.children);
    const sameShape = elements.length === next.length && next.every(([tag], i)=>elements[i].localName === tag);
    if (sameShape) {
        next.forEach(([, attributes], i)=>{
            const before = previous[i]?.[1] ?? {};
            for (const name of Object.keys(before))if (!(name in attributes)) elements[i].removeAttribute(name);
            setAttributes(elements[i], attributes);
        });
    } else {
        filter.replaceChildren(...next.map(([tag, attributes])=>{
            const element = document.createElementNS(SVG_NS, tag);
            setAttributes(element, attributes);
            return element;
        }));
    }
    return next;
}
function setAttributes(element, attributes) {
    for (const [name, value] of Object.entries(attributes)){
        const text = String(value);
        if (element.getAttribute(name) !== text) element.setAttribute(name, text);
    }
}
/**
 * The element a copy of the backdrop is refracted on, and the wrapper that clips it. Safari can paint filtered pixels
 * outside clip-path and rounded overflow, so a mask on the wrapper clips them; on the filtered layer itself, the mask
 * would make WebKit size the filter by the layer alone. The layer is sized by the caller to match the map, and its
 * children are managed by backdrop-copy.ts
 */ function createCopyLayer() {
    const wrap = document.createElement('span');
    wrap.setAttribute('aria-hidden', 'true');
    Object.assign(wrap.style, {
        position: 'absolute',
        inset: '0',
        overflow: 'hidden'
    });
    wrap.style.setProperty('-webkit-mask-image', '-webkit-radial-gradient(white, black)');
    const layer = document.createElement('span');
    Object.assign(layer.style, {
        position: 'absolute',
        top: '0',
        left: '0'
    });
    wrap.appendChild(layer);
    return {
        wrap,
        layer
    };
}
/**
 * Preloaded maps for glass filters. WebKit loads an <feImage> asynchronously and draws the filter without a map until it
 * has, so pointing the filter at a new map made the glass flash empty on every change (every keystroke in a search).
 * It also doesn't repaint an element when only the SVG filter it uses changes, so a changing glass kept its old look
 * until something forced a repaint. So a new map is loaded off to the side first; once it has, `onReady` puts it in the
 * filter (`shown`) and the saturation flips by a hair, a different but equivalent CSS filter that makes WebKit rebuild.
 * While maps change every frame (a press, a ripple, highlights moving), any map newer than the one shown is used as
 * soon as it loads, so a slow load never stalls the glass.
 * Chromium also draws the filter without a map while a new <feImage> href loads, so both single glasses and groups
 * use the loader on every rendering path
 */ function createMapLoader(onReady) {
    let flipped = false;
    let requested = 0;
    let shownAt = 0;
    let latest = '';
    let shown = '';
    return {
        /** The map the filter should use: the newest one that has loaded */ shown: ()=>shown,
        /** The saturation to write into the copy's CSS filter */ saturation: ()=>flipped ? 1.2001 : 1.2,
        request (href) {
            if (href === latest) return;
            latest = href;
            const order = ++requested;
            const image = new Image();
            image.onload = ()=>{
                if (order <= shownAt) return;
                shownAt = order;
                shown = href;
                flipped = !flipped;
                onReady(href);
            };
            image.src = href;
        }
    };
}

// What the current browser can render
// SVG filters inside `backdrop-filter` are only rendered by Chromium based browsers.
// Safari and Firefox drop the whole declaration when it contains `url()`, so we must
// fall back to a plain CSS glass there.
let svgBackdropSupport;
function getSvgBackdropSupport() {
    if (svgBackdropSupport === undefined) {
        const ua = navigator.userAgent;
        const isChromium = /Chrome\/|Chromium\/|Edg\//.test(ua) && !/Firefox\/|FxiOS|CriOS|EdgiOS/.test(ua);
        svgBackdropSupport = isChromium && typeof CSS !== 'undefined' && CSS.supports('backdrop-filter', 'url(#a)');
    }
    return svgBackdropSupport;
}
// WebKit: Safari, and every iOS browser
let webKit;
function isWebKit() {
    webKit ??= /AppleWebKit\//.test(navigator.userAgent) && !/Chrome\/|Chromium\/|Edg\/|Firefox\//.test(navigator.userAgent);
    return webKit;
}
// WebKit's Gaussian blur has a minimum kernel, so any blur below about half a pixel renders like ~0.6px and
// softens everything behind the glass. Chromium keeps blurs that small nearly invisible, so WebKit skips them
const WEBKIT_MIN_BLUR = 0.4;

// Where the light comes from. A fixed angle, or the pointer: one shared listener for the whole page, so any number
// of glasses can follow the cursor for the cost of a single event handler.
/** An angle in degrees the light comes from, clockwise from the top (CSS gradient convention: 0 is above,
 * 90 is to the right), or `'pointer'` to follow the cursor */ let pointer = null;
const subscribers = new Set();
let scheduled = false;
const onPointerMove = (event)=>{
    pointer = {
        x: event.clientX,
        y: event.clientY
    };
    if (scheduled) return;
    scheduled = true;
    // Coalesce to one update per frame however fast the pointer reports
    requestAnimationFrame(()=>{
        scheduled = false;
        for (const subscriber of subscribers)subscriber();
    });
};
/** Calls `subscriber` (at most once a frame) whenever the pointer moves. Returns the unsubscribe function */ function watchPointer(subscriber) {
    if (!subscribers.size) window.addEventListener('pointermove', onPointerMove, {
        passive: true
    });
    subscribers.add(subscriber);
    return ()=>{
        subscribers.delete(subscriber);
        if (!subscribers.size) window.removeEventListener('pointermove', onPointerMove);
    };
}
/** The light's angle for a glass occupying `rect` (viewport coordinates), or undefined before the pointer has moved */ function lightAngle(light, rect) {
    if (light === undefined) return undefined;
    if (light !== 'pointer') return light;
    if (!pointer) return undefined;
    const dx = pointer.x - (rect.left + rect.width / 2);
    const dy = pointer.y - (rect.top + rect.height / 2);
    // 0 is straight up, increasing clockwise
    return Math.atan2(dx, -dy) * 180 / Math.PI;
}
/** The light as a point in the coordinates of a box at `origin` (viewport), for shading glass of any shape */ function lightPoint(light, origin, width, height) {
    if (light === 'pointer' && pointer) return {
        x: pointer.x - origin.left,
        y: pointer.y - origin.top
    };
    const angle = (typeof light === 'number' ? light : 315) * Math.PI / 180;
    // A distant light in that direction, so its angle barely changes across the glass
    const far = Math.max(width, height) * 4;
    return {
        x: width / 2 + Math.sin(angle) * far,
        y: height / 2 - Math.cos(angle) * far
    };
}

// A glass on any element, without a framework. `createGlass` owns everything the effect needs inside the element:
// the glass layer, its SVG filter, measuring, displacement maps, and the backdrop copy for Safari and Firefox.
let glassCount = 0;
function settle(options) {
    return {
        width: options.width,
        height: options.height,
        radius: options.radius,
        ...resolveOutset(options.outset, options.px, options.py),
        depth: options.depth ?? 0,
        blur: options.blur ?? 0.1,
        dispersion: options.dispersion ?? 0.5,
        specular: options.specular ?? 0.5,
        light: options.light,
        pressable: options.pressable ?? false,
        ripple: options.ripple ?? false
    };
}
let reducedMotionQuery;
/** Whether the visitor asked for reduced motion. Read on every press, so changing the setting applies at once */ function prefersReducedMotion() {
    reducedMotionQuery ??= typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-reduced-motion: reduce)');
    return !!reducedMotionQuery?.matches;
}
/** The glass's look before it has measured itself: frosted, with its rim. Framework bindings can render this on the
 * server so the first paint already shows the glass */ function initialGlassStyle(options) {
    const s = settle(options);
    const frost = `blur(${s.blur}px) saturate(1.2)`;
    return {
        position: 'absolute',
        top: `${-s.top}px`,
        left: `${-s.left}px`,
        width: `calc(100% + ${s.left + s.right}px)`,
        height: `calc(100% + ${s.top + s.bottom}px)`,
        overflow: 'hidden',
        backdropFilter: frost,
        WebkitBackdropFilter: frost,
        boxShadow: createSpecularShadow(s.specular),
        // Inherit so CSS radius changes (late stylesheets, toggled classes) apply without re-measuring
        borderRadius: s.radius != null ? `${s.radius}px` : 'inherit',
        cursor: 'default',
        userSelect: 'none',
        // Clicks pass through to the content
        pointerEvents: 'none'
    };
}
/**
 * Turns `root` into glass: whatever is painted behind it is refracted through a lens shaped like the element.
 * Content inside `root` sits on top of the glass. A direct child marked `data-vaso` (rendered on the server, say)
 * is adopted as the glass layer; otherwise one is created.
 */ function createGlass(root, options = {}) {
    let current = {
        ...options
    };
    let settings = settle(current);
    root.setAttribute(GLASS_ROOT_ATTRIBUTE, '');
    if (getComputedStyle(root).position === 'static') root.style.position = 'relative';
    let container = Array.from(root.children).find((child)=>child.hasAttribute(GLASS_LAYER_ATTRIBUTE));
    const ownsContainer = !container;
    if (!container) {
        container = document.createElement('span');
        root.insertBefore(container, root.firstChild);
    }
    const glassLayer = container;
    const id = glassLayer.getAttribute(GLASS_LAYER_ATTRIBUTE) || `vaso-g${++glassCount}`;
    glassLayer.setAttribute(GLASS_LAYER_ATTRIBUTE, id);
    Object.assign(glassLayer.style, initialGlassStyle(options));
    // Without backdrop refraction (Safari, Firefox), refract a clone of what's behind the glass instead
    const svgSupported = getSvgBackdropSupport();
    const copyMode = !svgSupported;
    let geometry = null;
    let lastChange = 0;
    let settleTimer;
    let svg = null;
    let filter = null;
    let filterPrimitives = [];
    let copyWrap = null;
    let copyLayer = null;
    let detachCopy = null;
    let destroyed = false;
    // Press and ripples: while either is moving, the map is redrawn every frame with them in it
    // `calm`: the visitor asked for reduced motion, so the swell settles without overshooting
    const press = {
        value: 0,
        velocity: 0,
        target: 0,
        at: {
            x: 0,
            y: 0
        },
        calm: false
    };
    let ripples = [];
    let liveHref = null;
    // The copy's CSS filter: the SVG filter, then the frost
    let copyBlur = 0;
    const copyFilter = ()=>`url(#${id}) blur(${copyBlur}px) saturate(${maps.saturation()})`;
    // Show a map only once it has loaded, including in Chromium (see createMapLoader)
    const maps = createMapLoader(()=>render());
    let liveFrame = 0;
    let liveLast = 0;
    const settleLater = ()=>{
        clearTimeout(settleTimer);
        settleTimer = setTimeout(()=>measure(true), RESIZE_SETTLE_MS);
    };
    const measure = (settled = false)=>{
        if (destroyed) return;
        const { top, right, bottom, left } = settings;
        // offsetWidth/Height ignore CSS transforms, matching the filter's local coordinates
        const width = Math.max(1, (settings.width ?? root.offsetWidth) + left + right);
        const height = Math.max(1, (settings.height ?? root.offsetHeight) + top + bottom);
        // The layer either has the explicit radius or inherits the element's CSS radius
        const cssRadius = parseFloat(getComputedStyle(glassLayer).borderTopLeftRadius) || 0;
        const radius = Math.min(cssRadius, width / 2, height / 2);
        const prev = geometry;
        if (prev && !(settled && prev.stale) && prev.width === width && prev.height === height && prev.radius === radius) {
            return;
        }
        const bezel = Math.min(width, height) / 2 * BEZEL_RATIO;
        // A change right after another one is part of a continuous resize (dragging, animating). Drawing and
        // encoding a map for every intermediate size is wasted work, so stretch the last one until it settles
        const now = performance.now();
        const resizing = !settled && !!prev && now - lastChange < RESIZE_SETTLE_MS;
        lastChange = now;
        clearTimeout(settleTimer);
        let href;
        let stale = false;
        if (resizing) {
            const cached = getDisplacementMap(width, height, radius, bezel, true);
            href = cached ?? prev.href;
            stale = !cached;
            if (stale) settleLater();
        } else {
            href = getDisplacementMap(width, height, radius, bezel) ?? '';
        }
        geometry = {
            width,
            height,
            radius,
            href,
            stale
        };
        render();
    };
    const render = ()=>{
        if (destroyed) return;
        const { top, right, bottom, left, depth, blur, dispersion, specular } = settings;
        const useSvgFilter = svgSupported && !!geometry?.href;
        const useCopyFilter = copyMode && !!geometry?.href;
        const bezel = geometry ? Math.min(geometry.width, geometry.height) / 2 * BEZEL_RATIO : 0;
        // The map stores unit vectors in [-0.5, 0.5], so double the scale to reach full offset
        // A press deepens the lens as the glass swells
        const scale = 2 * depth * bezel * REFRACTION * (1 + 0.3 * press.value);
        const { spread, spectrum } = dispersionBands({
            bezel,
            depth,
            dispersion,
            shorterSide: geometry ? Math.min(geometry.width, geometry.height) : Infinity,
            copy: copyMode
        });
        // WebKit sizes the copy's filter by a frame around the whole copy instead of by the glass, so the filter is
        // written in fractions of that frame, which backdrop-copy.ts measures. Pixel values go in data attributes for it
        const framed = useCopyFilter && isWebKit();
        const visibleBlur = framed && blur < WEBKIT_MIN_BLUR ? 0 : blur;
        // Avoid brightness/contrast boosts here: they clip light backdrops to flat white
        const frost = `blur(${visibleBlur}px) saturate(1.2)`;
        // Without backdrop refraction (Safari, Firefox), keep the same blur as Chromium. The backdrop copy
        // covers what it can; the specular rim and shadow still outline the glass elsewhere
        const backdropFilter = useSvgFilter ? `url(#${id}) ${frost}` : frost;
        const style = glassLayer.style;
        style.top = `${-top}px`;
        style.left = `${-left}px`;
        style.width = geometry ? `${geometry.width}px` : `calc(100% + ${left + right}px)`;
        style.height = geometry ? `${geometry.height}px` : `calc(100% + ${top + bottom}px)`;
        style.backdropFilter = backdropFilter;
        style.setProperty('-webkit-backdrop-filter', backdropFilter);
        style.boxShadow = createSpecularShadow(specular, settings.light === undefined ? undefined : lightAngle(settings.light, root.getBoundingClientRect()));
        style.transform = press.value > 0.001 ? `scale(${1 + 0.035 * press.value})` : '';
        style.borderRadius = settings.radius != null ? `${settings.radius}px` : 'inherit';
        if (useCopyFilter && geometry) {
            if (!copyWrap || !copyLayer) {
                ({ wrap: copyWrap, layer: copyLayer } = createCopyLayer());
                glassLayer.appendChild(copyWrap);
            }
            const layerStyle = copyLayer.style;
            layerStyle.width = `${geometry.width}px`;
            layerStyle.height = `${geometry.height}px`;
            // Clip the copy so the element's bounding box, used by objectBoundingBox filters, is the glass. Except
            // in WebKit, which counts positioned descendants regardless; it measures a frame around the copy instead,
            // and leaving overflow visible makes every WebKit version measure that same frame. Not rounded:
            // refraction samples next to the rim, where a rounded edge is transparent and leaves a colored fringe in
            // the bands that bend least. clip-path rounds the filtered output instead
            layerStyle.overflow = framed ? 'visible' : 'hidden';
            copyBlur = visibleBlur;
            layerStyle.filter = copyFilter();
        }
        if ((useSvgFilter || useCopyFilter) && geometry) {
            writeFilter(geometry, scale, spread, spectrum, framed);
        }
        // Clone what's behind the glass into it and keep the clone aligned (see backdrop-copy.ts)
        if (useCopyFilter && !detachCopy && copyLayer) {
            detachCopy = attachBackdropCopy({
                wrapper: root,
                container: glassLayer,
                layer: copyLayer,
                filter: isWebKit() ? filter : null
            });
        }
    };
    const writeFilter = (geometry, scale, spread, spectrum, framed)=>{
        if (!svg || !filter) {
            ({ svg, filter } = createFilter(id));
            // Right after the layer, ahead of the content; backdrop-copy.ts recognizes it as the glass's own <svg>
            glassLayer.after(svg);
        }
        // Framed filters keep the whole frame as their region: WebKit misplaces the source for a smaller one.
        // Each primitive is limited to the glass instead, which also keeps the work to the glass's size
        setAttributes(filter, filterRegion(framed, {
            x: 0,
            y: 0,
            width: geometry.width,
            height: geometry.height
        }));
        // Keep the loaded map while a press, ripple or resize draws the next one. Chromium also
        // drops refraction if an unloaded map is put straight into the filter.
        // `||`, not `??`: drawLiveMap returns '' when it can't get a 2D context, and then the static map should show
        maps.request(liveHref || geometry.href);
        const href = maps.shown();
        const map = href ? {
            href
        } : {};
        filterPrimitives = patchFilter(filter, refractionPrimitives({
            framed,
            map: framed ? map : {
                ...map,
                x: 0,
                y: 0,
                width: geometry.width,
                height: geometry.height
            },
            scale,
            spread,
            spectrum
        }), filterPrimitives);
    };
    // How long a ripple runs, and how fast and wide its ring is
    const RIPPLE_LIFE = 1.6;
    const RIPPLE_SPEED = 380;
    const RIPPLE_WIDTH = 20;
    const live = (now)=>{
        liveFrame = 0;
        if (destroyed || !geometry) return;
        const t = now / 1000;
        const dt = Math.min(0.05, t - (liveLast || t));
        liveLast = t;
        // A slightly underdamped spring, so the glass overshoots a little as it swells and settles. With reduced motion
        // it's critically damped (2√300): the glass still answers the press, but doesn't wobble
        press.velocity += ((press.target - press.value) * 300 - press.velocity * (press.calm ? 34.6 : 20)) * dt;
        press.value += press.velocity * dt;
        ripples = ripples.filter((r)=>t - r.t0 < RIPPLE_LIFE);
        const settled = Math.abs(press.value) < 0.002 && Math.abs(press.velocity) < 0.01 && press.target === 0;
        if (settled && !ripples.length) {
            press.value = press.velocity = 0;
            liveHref = null;
            liveLast = 0;
            render();
            return;
        }
        const { width, height, radius } = geometry;
        const bezel = Math.min(width, height) / 2 * BEZEL_RATIO;
        const lens = Math.min(52, Math.min(width, height) * 0.35);
        const pressed = press.value;
        liveHref = drawLiveMap(width, height, radius, bezel, (x, y, inside, out)=>{
            const edge = Math.min(1, Math.max(inside, 0) / 6);
            for (const r of ripples){
                const age = t - r.t0;
                const dx = x - r.x;
                const dy = y - r.y;
                const dist = Math.sqrt(dx * dx + dy * dy) || 1;
                const u = (dist - age * RIPPLE_SPEED) / RIPPLE_WIDTH;
                if (u < -3 || u > 3) continue;
                const wave = Math.sin(u * 2.2) * Math.exp(-u * u) * Math.exp(-age * 1.8) * 0.7 * edge;
                out.x += dx / dist * wave;
                out.y += dy / dist * wave;
            }
            // The finger swells the glass under it into a small magnifying lens
            if (pressed > 0.01) {
                const dx = x - press.at.x;
                const dy = y - press.at.y;
                const dist = Math.sqrt(dx * dx + dy * dy) || 1;
                const k = Math.exp(-(dist * dist) / (2 * lens * lens)) * Math.min(1, dist / lens) * pressed * 0.4 * edge;
                out.x -= dx / dist * k;
                out.y -= dy / dist * k;
            }
        });
        render();
        liveFrame = requestAnimationFrame(live);
    };
    const animate = ()=>{
        if (!liveFrame) liveFrame = requestAnimationFrame(live);
    };
    // Pointer position in the glass's own pixels (it may be scaled by a CSS transform)
    const toGlass = (event)=>{
        const box = root.getBoundingClientRect();
        const sx = box.width ? root.offsetWidth / box.width : 1;
        const sy = box.height ? root.offsetHeight / box.height : 1;
        return {
            x: (event.clientX - box.left) * sx + settings.left,
            y: (event.clientY - box.top) * sy + settings.top
        };
    };
    const onDown = (event)=>{
        if (!settings.pressable && !settings.ripple) return;
        const at = toGlass(event);
        // With reduced motion, a press still swells the glass (calmly), but no ripple runs through it
        const reduced = prefersReducedMotion();
        if (settings.pressable) {
            press.target = 1;
            press.at = at;
            press.calm = reduced;
        }
        if (settings.ripple && !reduced) ripples.push({
            ...at,
            t0: performance.now() / 1000
        });
        if (settings.pressable || ripples.length) animate();
    };
    const onMove = (event)=>{
        if (press.target) press.at = toGlass(event);
    };
    const onUp = ()=>{
        if (!press.target) return;
        press.target = 0;
        animate();
    };
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointermove', onMove);
    for (const type of [
        'pointerup',
        'pointercancel',
        'pointerleave'
    ])root.addEventListener(type, onUp);
    // A pointer light only changes the rim, so it skips everything else
    const shade = ()=>{
        if (!destroyed && settings.light === 'pointer') {
            glassLayer.style.boxShadow = createSpecularShadow(settings.specular, lightAngle('pointer', root.getBoundingClientRect()));
        }
    };
    let unwatch = settings.light === 'pointer' ? watchPointer(shade) : null;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(()=>measure());
    observer?.observe(root);
    measure();
    if (!geometry) render();
    return {
        id,
        update (options) {
            if (destroyed) return;
            current = {
                ...current,
                ...options
            };
            const next = settle(current);
            const prev = settings;
            const changed = Object.keys(next).some((key)=>next[key] !== prev[key]);
            if (!changed) return;
            settings = next;
            const sized = [
                'width',
                'height',
                'radius',
                'top',
                'right',
                'bottom',
                'left'
            ].some((key)=>next[key] !== prev[key]);
            if (sized) {
                // The radius is read back from the layer's computed style, so apply it before measuring
                glassLayer.style.borderRadius = next.radius != null ? `${next.radius}px` : 'inherit';
                measure();
                // An earlier redraw may have been waiting for the size to settle; a new size cancels it, so ask again
                if (geometry?.stale) settleLater();
            }
            if (next.light === 'pointer' && !unwatch) unwatch = watchPointer(shade);
            if (next.light !== 'pointer' && unwatch) {
                unwatch();
                unwatch = null;
            }
            render();
        },
        destroy () {
            destroyed = true;
            cancelAnimationFrame(liveFrame);
            unwatch?.();
            root.removeEventListener('pointerdown', onDown);
            root.removeEventListener('pointermove', onMove);
            for (const type of [
                'pointerup',
                'pointercancel',
                'pointerleave'
            ])root.removeEventListener(type, onUp);
            observer?.disconnect();
            clearTimeout(settleTimer);
            detachCopy?.();
            svg?.remove();
            copyWrap?.remove();
            if (ownsContainer) glassLayer.remove();
        }
    };
}

// Glass of any shape: a signed distance field sampled on a coarse grid, turned into a displacement map with the
// same refraction profile as a single glass. Groups union their members' rounded rectangles here with a smooth
// minimum, which is what makes neighbouring glass flow into each other.
/** Distance to a rounded rectangle's edge; negative inside */ function sdRoundRect(px, py, rect) {
    const hw = rect.width / 2;
    const hh = rect.height / 2;
    const r = Math.min(rect.radius, hw, hh);
    const qx = Math.abs(px - rect.x) - hw + r;
    const qy = Math.abs(py - rect.y) - hh + r;
    const ox = qx > 0 ? qx : 0;
    const oy = qy > 0 ? qy : 0;
    return Math.min(Math.max(qx, qy), 0) + Math.sqrt(ox * ox + oy * oy) - r;
}
/** Polynomial smooth minimum: unions two fields with a liquid neck about `k` wide */ function smin(a, b, k) {
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.min(a, b) - h * h * k * 0.25;
}
function rectBounds(rects, pad = 0) {
    const b = [
        Infinity,
        Infinity,
        -Infinity,
        -Infinity
    ];
    for (const r of rects){
        b[0] = Math.min(b[0], r.x - r.width / 2 - pad);
        b[1] = Math.min(b[1], r.y - r.height / 2 - pad);
        b[2] = Math.max(b[2], r.x + r.width / 2 + pad);
        b[3] = Math.max(b[3], r.y + r.height / 2 + pad);
    }
    return b;
}
/** How far the drop shadow reaches past the edge, which the grid also has to cover */ const SHADOW_REACH = 22;
const FAR = 1e4;
// The map is smooth, so a coarse grid is enough
const MAX_FIELD_CELLS = 70_000;
/** The distance field and its outward normals on a coarse grid, plus the displacement map drawn from them */ class Field {
    resize(width, height) {
        this.width = width;
        this.height = height;
        this.scale = Math.min(0.5, Math.sqrt(MAX_FIELD_CELLS / Math.max(1, width * height)));
        this.cols = Math.max(1, Math.round(width * this.scale));
        this.rows = Math.max(1, Math.round(height * this.scale));
        const cells = this.cols * this.rows;
        this.grid = new Float32Array(cells);
        this.normalX = new Float32Array(cells);
        this.normalY = new Float32Array(cells);
        this.image = new ImageData(this.cols, this.rows);
        this.bmp = null;
    }
    /** Samples the smooth union of `rects`. Each shape only touches the cells near it, so many small shapes stay cheap */ sample(rects, smooth) {
        const { cols, rows, scale: s, grid, normalX, normalY } = this;
        const margin = SHADOW_REACH + 8 + smooth;
        const [bx0, by0, bx1, by1] = rects.length ? rectBounds(rects, margin) : [
            0,
            0,
            -1,
            -1
        ];
        const x0 = Math.max(0, Math.floor(bx0 * s));
        const y0 = Math.max(0, Math.floor(by0 * s));
        const x1 = Math.min(cols - 1, Math.ceil(bx1 * s));
        const y1 = Math.min(rows - 1, Math.ceil(by1 * s));
        this.region = [
            x0,
            y0,
            x1,
            y1
        ];
        if (x1 < x0 || y1 < y0) return;
        for(let y = y0; y <= y1; y++)grid.fill(FAR, y * cols + x0, y * cols + x1 + 1);
        for (const rect of rects){
            const cx0 = Math.max(x0, Math.floor((rect.x - rect.width / 2 - margin) * s));
            const cy0 = Math.max(y0, Math.floor((rect.y - rect.height / 2 - margin) * s));
            const cx1 = Math.min(x1, Math.ceil((rect.x + rect.width / 2 + margin) * s));
            const cy1 = Math.min(y1, Math.ceil((rect.y + rect.height / 2 + margin) * s));
            for(let y = cy0; y <= cy1; y++){
                const py = (y + 0.5) / s;
                for(let x = cx0; x <= cx1; x++){
                    const i = y * cols + x;
                    const d = sdRoundRect((x + 0.5) / s, py, rect);
                    const g = grid[i];
                    grid[i] = g >= FAR ? d : smooth > 0 ? smin(g, d, smooth) : Math.min(g, d);
                }
            }
        }
        for(let y = y0; y <= y1; y++){
            for(let x = x0; x <= x1; x++){
                const gx = grid[y * cols + Math.min(x + 1, x1)] - grid[y * cols + Math.max(x - 1, x0)];
                const gy = grid[Math.min(y + 1, y1) * cols + x] - grid[Math.max(y - 1, y0) * cols + x];
                const len = Math.sqrt(gx * gx + gy * gy) || 1;
                normalX[y * cols + x] = gx / len;
                normalY[y * cols + x] = gy / len;
            }
        }
    }
    /** Displacement map: R/G hold the offset (light bends inward at the bezel), B the coverage that cuts out the
   * shape, A stays opaque so the offsets survive premultiplication. Returned as an uncompressed BMP blob URL:
   * building it is a byte copy, cheap enough for every frame of an animation. The caller revokes it.
   * `crop` limits the image to those cells, [col0, row0, col1, row1) */ draw(bezel, crop) {
        const image = this.image;
        const data = image.data;
        new Uint32Array(data.buffer).fill(0xff008080);
        const [x0, y0, x1, y1] = this.region;
        const { cols, scale: s, grid, normalX, normalY } = this;
        for(let y = y0; y <= y1; y++){
            for(let x = x0; x <= x1; x++){
                const i = y * cols + x;
                const d = grid[i];
                const coverage = Math.min(Math.max(0.5 - d * s, 0), 1);
                if (coverage <= 0) continue;
                const depth = -d;
                let dx = 0;
                let dy = 0;
                if (depth < bezel) {
                    const m = sampleProfile(Math.max(depth, 0) / bezel);
                    dx = -normalX[i] * m;
                    dy = -normalY[i] * m;
                }
                const o = i * 4;
                data[o] = 128 + dx * 127;
                data[o + 1] = 128 + dy * 127;
                data[o + 2] = coverage * 255;
            }
        }
        return this.toBmpUrl(crop ?? [
            0,
            0,
            this.cols,
            this.rows
        ]);
    }
    toBmpUrl([c0, r0, c1, r1]) {
        const { width: cols, data } = this.image;
        const w = Math.max(1, c1 - c0);
        const h = Math.max(1, r1 - r0);
        const HEADER = 54;
        const size = HEADER + w * h * 4;
        if (!this.bmp || this.bmpWidth !== w || this.bmpHeight !== h) {
            this.bmpWidth = w;
            this.bmpHeight = h;
            this.bmp = new Uint8Array(size);
            const view = new DataView(this.bmp.buffer);
            view.setUint8(0, 0x42); // 'B'
            view.setUint8(1, 0x4d); // 'M'
            view.setUint32(2, size, true);
            view.setUint32(10, HEADER, true);
            view.setUint32(14, 40, true); // BITMAPINFOHEADER
            view.setInt32(18, w, true);
            view.setInt32(22, -h, true); // negative height: rows run top to bottom
            view.setUint16(26, 1, true);
            view.setUint16(28, 32, true); // BGRA
            view.setUint32(34, w * h * 4, true);
        }
        const out = this.bmp;
        for(let y = 0, o = HEADER; y < h; y++){
            for(let x = 0, i = ((y + r0) * cols + c0) * 4; x < w; x++, i += 4, o += 4){
                out[o] = data[i + 2];
                out[o + 1] = data[i + 1];
                out[o + 2] = data[i];
                out[o + 3] = 255;
            }
        }
        return URL.createObjectURL(new Blob([
            out
        ], {
            type: 'image/bmp'
        }));
    }
    /** The sampled region as distance + normal texels for the GPU highlights */ pack(into) {
        const [x0, y0, x1, y1] = this.region;
        const width = Math.max(0, x1 - x0 + 1);
        const height = Math.max(0, y1 - y0 + 1);
        const data = into.length >= width * height * 4 ? into : new Float32Array(width * height * 4);
        for(let y = 0; y < height; y++){
            for(let x = 0; x < width; x++){
                const i = (y + y0) * this.cols + x + x0;
                const o = (y * width + x) * 4;
                data[o] = this.grid[i];
                data[o + 1] = this.normalX[i];
                data[o + 2] = this.normalY[i];
            }
        }
        return {
            data,
            width,
            height,
            x0,
            y0
        };
    }
    constructor(){
        this.width = 0;
        this.height = 0;
        /** Grid cells per pixel */ this.scale = 0.5;
        this.cols = 0;
        this.rows = 0;
        this.grid = new Float32Array(0);
        this.normalX = new Float32Array(0);
        this.normalY = new Float32Array(0);
        /** The part of the grid sampled for the current shapes: [col0, row0, col1, row1] */ this.region = [
            0,
            0,
            -1,
            -1
        ];
        this.image = null;
        this.bmp = null;
        this.bmpWidth = 0;
        this.bmpHeight = 0;
    }
}

// GPU shading for glass of any shape: rim light, body tint, far-side glow, sheen, thin-film color and the drop
// shadow. It reads the coarse distance field (distance + outward normal per cell) that the displacement map pass
// already computed, so the CPU only ever touches the low-resolution grid.
const VERTEX = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform highp sampler2D uGrid;
uniform vec2 uOrigin;     // region origin, in grid cells
uniform vec2 uRegion;     // region size, in grid cells
uniform float uMs;        // grid cells per css px
uniform float uSs;        // canvas px per css px
uniform float uH;         // canvas height in px
uniform vec2 uLight;
uniform float uTint;
uniform vec3 uTintColor;
uniform float uRim;
uniform float uGlow;
uniform float uShadow;
uniform float uIri;
uniform float uRimWidth;
uniform float uBezel;
uniform float uTime;
uniform float uSheen;
out vec4 outColor;

const float REACH = 22.0;

vec4 cell(ivec2 c) {
  c = clamp(c, ivec2(0), ivec2(uRegion) - 1);
  return texelFetch(uGrid, c, 0);
}

vec4 field(vec2 p) {
  vec2 f = p * uMs - 0.5 - uOrigin;
  if (f.x < -1.0 || f.y < -1.0 || f.x > uRegion.x || f.y > uRegion.y) return vec4(1e4, 0.0, 0.0, 0.0);
  vec2 i = floor(f);
  vec2 t = f - i;
  ivec2 c = ivec2(i);
  return mix(mix(cell(c), cell(c + ivec2(1, 0)), t.x), mix(cell(c + ivec2(0, 1)), cell(c + ivec2(1, 1)), t.x), t.y);
}

void over(inout vec4 dst, vec3 color, float alpha) {
  dst = vec4(color * alpha, alpha) + dst * (1.0 - alpha);
}

vec3 film(float phase) {
  return 0.5 + 0.5 * cos(6.28318 * (phase + vec3(0.0, 0.33, 0.67)));
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uH - gl_FragCoord.y) / uSs;
  vec4 F = field(p);
  float d = F.x;
  if (d > REACH + 2.0) { outColor = vec4(0.0); return; }
  float coverage = clamp(0.5 - d * uSs, 0.0, 1.0);
  vec4 col = vec4(0.0);

  // Drop shadow: the field sampled a few pixels up, so the shadow falls below the glass
  if (uShadow > 0.0 && coverage < 1.0) {
    float ds = field(p - vec2(0.0, 5.0)).x;
    if (ds < REACH) {
      float k = max(ds, 0.0) / REACH;
      col.a = uShadow * (1.0 - k) * (1.0 - k) * (1.0 - coverage);
    }
  }

  if (coverage > 0.0) {
    vec2 n = F.yz;
    n = length(n) > 1e-5 ? normalize(n) : vec2(0.0, -1.0);
    vec2 L = normalize(uLight - p + 1e-5);
    float facing = dot(n, L);
    float depth = max(-d, 0.0);

    over(col, uTintColor / 255.0, uTint * coverage);

    // Broad sheen on the slope of the bezel that faces the light
    float slope = exp(-depth / (uBezel * 0.45));
    over(col, vec3(1.0), uSheen * slope * max(facing, 0.0) * max(facing, 0.0) * coverage);

    // Light entering on the near side exits and pools on the far side of the bezel
    float pool = uGlow * max(-facing, 0.0) * exp(-depth / (uBezel * 0.55)) * coverage;
    over(col, vec3(1.0), pool);

    // Fresnel rim: brightest where the rim faces the light, with a fainter kick on the opposite edge
    float lit = facing > 0.0 ? 0.18 + 0.82 * facing * facing : 0.18 + 0.5 * pow(-facing, 3.0);
    float rimA = min(1.0, uRim * exp(-depth / uRimWidth) * lit * coverage * 1.15);
    vec3 rimColor = vec3(1.0);
    if (uIri > 0.0) {
      // Thin-film interference: hue drifts with depth into the rim, direction and time
      float phase = depth * 0.09 + atan(n.y, n.x) * 0.5 + uTime * 0.6;
      rimColor = mix(vec3(1.0), 0.62 + 0.38 * (film(phase) * 2.0 - 1.0), uIri);
    }
    over(col, rimColor, rimA);

    if (uIri > 0.0) {
      float phase = depth * 0.012 + (p.x + p.y) * 0.002 + uTime * 0.25;
      over(col, film(phase), 0.16 * uIri * coverage * exp(-depth / (uBezel * 1.4)));
    }
  }
  outColor = col;
}`;
/** Size steps for the shared drawing buffer, so it rarely needs to be reallocated */ const BUFFER_STEP = 256;
let shared;
/** One WebGL context for every glass layer on the page. Browsers only keep around 16 contexts alive per page and
 * drop the oldest beyond that, so each layer renders here in turn and copies the result into its own 2D canvas */ class Highlights {
    static shared() {
        if (shared !== undefined) return shared;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = BUFFER_STEP;
        const gl = canvas.getContext('webgl2', {
            premultipliedAlpha: true,
            antialias: false,
            alpha: true
        });
        try {
            shared = gl ? new Highlights(gl) : null;
        } catch  {
            shared = null;
        }
        // If the context is lost, glass keeps refracting without the shaded rim
        canvas.addEventListener('webglcontextlost', ()=>shared = null);
        return shared;
    }
    constructor(gl){
        this.uniforms = {};
        this.gl = gl;
        const compile = (type, src)=>{
            const shader = gl.createShader(type);
            gl.shaderSource(shader, src);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
            return shader;
        };
        const program = gl.createProgram();
        gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
        gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'link');
        this.program = program;
        gl.useProgram(program);
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
            -1,
            -1,
            1,
            -1,
            -1,
            1,
            1,
            1
        ]), gl.STATIC_DRAW);
        const loc = gl.getAttribLocation(program, 'aPos');
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        this.texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        for (const name of [
            'uGrid',
            'uOrigin',
            'uRegion',
            'uMs',
            'uSs',
            'uH',
            'uLight',
            'uTint',
            'uTintColor',
            'uRim',
            'uGlow',
            'uShadow',
            'uIri',
            'uRimWidth',
            'uBezel',
            'uTime',
            'uSheen'
        ]){
            this.uniforms[name] = gl.getUniformLocation(program, name);
        }
    }
    draw(shading, grid, mapScale, specScale, target, /** Only shade and copy this part of the target (canvas px), and clear `clear` first. The glass is usually a
     * small part of its canvas, and copying the whole canvas every frame of an animation is what costs */ region, clear) {
        const gl = this.gl;
        const canvas = gl.canvas;
        const tw = target.width;
        const th = target.height;
        // Grow the shared buffer to fit the largest layer; it never shrinks
        if (canvas.width < tw || canvas.height < th) {
            canvas.width = Math.max(canvas.width, Math.ceil(tw / BUFFER_STEP) * BUFFER_STEP);
            canvas.height = Math.max(canvas.height, Math.ceil(th / BUFFER_STEP) * BUFFER_STEP);
        }
        const area = region ?? {
            x: 0,
            y: 0,
            width: tw,
            height: th
        };
        // Render into the bottom-left corner, which is where WebGL's origin is (and y runs upward)
        gl.viewport(0, 0, tw, th);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(area.x, th - area.y - area.height, area.width, area.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        const ctx = target.getContext('2d');
        const wipe = clear ?? area;
        ctx.clearRect(wipe.x, wipe.y, wipe.width, wipe.height);
        if (grid.width < 1 || grid.height < 1 || area.width < 1 || area.height < 1) return;
        gl.bindTexture(gl.TEXTURE_2D, this.texture);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, grid.width, grid.height, 0, gl.RGBA, gl.FLOAT, grid.data.subarray(0, grid.width * grid.height * 4));
        const u = this.uniforms;
        const { look, light } = shading;
        const tint = look.tintColor ?? [
            255,
            255,
            255
        ];
        gl.uniform1i(u.uGrid, 0);
        gl.uniform2f(u.uOrigin, grid.x0, grid.y0);
        gl.uniform2f(u.uRegion, grid.width, grid.height);
        gl.uniform1f(u.uMs, mapScale);
        gl.uniform1f(u.uSs, specScale);
        gl.uniform1f(u.uH, th);
        gl.uniform2f(u.uLight, light.x, light.y);
        gl.uniform1f(u.uTint, look.tint ?? 0.06);
        gl.uniform3f(u.uTintColor, tint[0], tint[1], tint[2]);
        gl.uniform1f(u.uRim, look.rim ?? 0.75);
        gl.uniform1f(u.uGlow, look.glow ?? 0.35);
        gl.uniform1f(u.uShadow, look.shadow ?? 0.22);
        gl.uniform1f(u.uIri, look.iridescence ?? 0);
        gl.uniform1f(u.uRimWidth, look.rimWidth ?? 1.4);
        gl.uniform1f(u.uBezel, shading.bezel);
        gl.uniform1f(u.uTime, shading.time ?? 0);
        gl.uniform1f(u.uSheen, look.sheen ?? 0.12);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        // Same task as the draw, so the drawing buffer is still intact; in canvas coordinates it sits at the bottom
        ctx.drawImage(canvas, area.x, canvas.height - th + area.y, area.width, area.height, area.x, area.y, area.width, area.height);
    }
}

// Glass that merges. A group draws one glass for all its members: their rounded rectangles are unioned with a
// smooth minimum, so members that come close grow a liquid neck between them and flow into one shape.
//
// Members keep their own layout and content; the group only reads where they are. It follows them every frame
// while visible, so members moved by CSS transitions, transforms or springs merge and split on their own.
// Chromium refracts the real backdrop. Safari and Firefox refract a copy of it instead, like a single glass does
// (see backdrop-copy.ts): the copy fills the group's layer and the same filter cuts it to the members' shape.
// Filter regions snap to this grid so moving members don't rewrite the filter every frame
const REGION_STEP = 32;
let groupCount = 0;
const memberSettings = (options = {})=>({
        sides: resolveOutset(options.outset, options.px, options.py),
        radius: options.radius
    });
function createGlassGroup(root, options = {}) {
    let current = {
        ...options
    };
    const id = `vaso-group-${++groupCount}`;
    root.setAttribute('data-vaso-group', id);
    if (getComputedStyle(root).position === 'static') root.style.position = 'relative';
    const overflow = ()=>current.overflow ?? 64;
    // The glass: one layer refracting the backdrop, cut to the members' shape by the filter
    const layer = document.createElement('span');
    layer.setAttribute('aria-hidden', 'true');
    layer.setAttribute('data-vaso-group-layer', '');
    Object.assign(layer.style, {
        position: 'absolute',
        pointerEvents: 'none',
        userSelect: 'none'
    });
    // Rim, sheen and shadow, shaded on the GPU from the same field
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, {
        position: 'absolute',
        pointerEvents: 'none'
    });
    const { svg, filter } = createFilter(id);
    setAttributes(filter, {
        filterUnits: 'userSpaceOnUse',
        primitiveUnits: 'userSpaceOnUse',
        'color-interpolation-filters': 'sRGB'
    });
    let primitives = [];
    // Without backdrop refraction (Safari, Firefox) the layer holds a copy of the backdrop, filtered with `filter`.
    // WebKit sizes that filter by a frame around the whole copy, so it's written in fractions of the frame, which
    // backdrop-copy.ts measures and fills in
    const copyMode = !getSvgBackdropSupport();
    const framed = copyMode && isWebKit();
    let copyLayer = null;
    let detachCopy = null;
    let copyBlur = 0;
    // The copy's CSS filter: the SVG filter, then the frost
    const applyCopyFilter = ()=>{
        if (copyLayer && !destroyed) copyLayer.style.filter = `url(#${id}) blur(${copyBlur}px) saturate(${maps.saturation()})`;
    };
    // Maps load before they're shown (see createMapLoader). Chromium too draws the filter without a map while a new
    // <feImage> href loads, so moving members made the glass flash on every frame. Each map is shown once it has loaded,
    // together with the part of the layer it was drawn for: WebKit's crop area, or the filter region elsewhere
    const areas = new Map();
    const regions = new Map();
    const maps = createMapLoader((href)=>{
        if (destroyed) return;
        if (framed) area = areas.get(href) ?? area;
        else applyRegion(regions.get(href));
        filter.querySelector('feImage')?.setAttribute('href', href);
        // The map and the area it covers change in the same frame
        detachCopy?.refresh();
        applyCopyFilter();
    });
    const shownMap = ()=>maps.shown();
    // The part of the layer WebKit filters, in layer pixels, matching the cropped map
    let area = {
        x: 0,
        y: 0,
        width: 1,
        height: 1
    };
    root.insertBefore(layer, root.firstChild);
    if (copyMode) {
        // Marked as glass, so this copy and the copies of other glasses leave the layer, rim canvas and filter out
        for (const el of [
            layer,
            canvas,
            svg
        ])el.setAttribute(GLASS_LAYER_ATTRIBUTE, el === layer ? id : '');
        const copy = createCopyLayer();
        copyLayer = copy.layer;
        // Overflow visible in WebKit, which measures a frame around the copy anyway (see glass.ts)
        copyLayer.style.overflow = framed ? 'visible' : 'hidden';
        layer.append(copy.wrap);
        layer.after(canvas, svg);
    } else {
        layer.after(canvas, svg);
        layer.style.backdropFilter = `url(#${id}) saturate(1.2)`;
    }
    const members = new Map();
    const field = new Field();
    let packed = new Float32Array(0);
    let size = {
        width: 0,
        height: 0
    };
    let ratio = 1;
    let shapeKey = '';
    let shadeKey = '';
    let filterKey = '';
    let region = '';
    let rects = [];
    let shaded = null;
    let bezel = 0;
    let visible = true;
    let raf = 0;
    let destroyed = false;
    const urls = [];
    // The filter region, written only with the map it was drawn for (see maps)
    const applyRegion = (next)=>{
        if (!next || next === region) return;
        region = next;
        const [x, y, w, h] = next.split(',');
        filter.setAttribute('x', x);
        filter.setAttribute('y', y);
        filter.setAttribute('width', w);
        filter.setAttribute('height', h);
    };
    const place = ()=>{
        const pad = `${-overflow()}px`;
        for (const el of [
            layer,
            canvas
        ])Object.assign(el.style, {
            top: pad,
            left: pad
        });
        layer.style.right = layer.style.bottom = pad;
    };
    place();
    const resize = ()=>{
        const width = layer.offsetWidth;
        const height = layer.offsetHeight;
        const nextRatio = Math.min(window.devicePixelRatio || 1, 2);
        if (width === size.width && height === size.height && nextRatio === ratio) return;
        size = {
            width,
            height
        };
        ratio = nextRatio;
        field.resize(width, height);
        canvas.width = Math.max(1, Math.round(width * ratio));
        canvas.height = Math.max(1, Math.round(height * ratio));
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        if (copyLayer) {
            copyLayer.style.width = `${width}px`;
            copyLayer.style.height = `${height}px`;
        }
        shapeKey = shadeKey = filterKey = region = '';
        shaded = null;
    };
    const measure = (origin)=>{
        const next = [];
        for (const [el, member] of members){
            const box = el.getBoundingClientRect();
            if (!box.width && !box.height) continue;
            const { top, right, bottom, left } = member.sides;
            const width = box.width + left + right;
            const height = box.height + top + bottom;
            const css = member.radius ?? (parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
            next.push({
                x: box.left - origin.left - left + width / 2,
                y: box.top - origin.top - top + height / 2,
                width,
                height,
                radius: Math.min(css, width / 2, height / 2)
            });
        }
        return next;
    };
    const writeFilter = ()=>{
        const depth = current.depth ?? 1;
        const blur = current.blur ?? 0.1;
        // The map stores unit vectors, so double the scale to reach the full offset (as a single glass does)
        const scale = 2 * depth * bezel * REFRACTION;
        const { spread, spectrum } = dispersionBands({
            bezel,
            depth,
            dispersion: current.dispersion ?? 0.5,
            shorterSide: rects.length ? Math.min(...rects.map((r)=>Math.min(r.width, r.height))) : 0,
            copy: copyMode
        });
        const key = `${scale.toFixed(2)}|${spread.toFixed(2)}|${spectrum?.length ?? 0}|${blur}|${size.width}x${size.height}`;
        if (key === filterKey) return;
        filterKey = key;
        // The whole frame is the region when framed: WebKit misplaces the source for a smaller one. Otherwise the region
        // follows the members (see tick)
        if (framed) setAttributes(filter, filterRegion(true, {
            x: 0,
            y: 0,
            width: 1,
            height: 1
        }));
        primitives = patchFilter(filter, refractionPrimitives({
            framed,
            // The href is set as the members move, in tick
            map: framed ? {} : {
                x: 0,
                y: 0,
                width: size.width,
                height: size.height
            },
            scale,
            spread,
            spectrum,
            // The real backdrop is blurred inside the filter; a copy is blurred by CSS after it
            blur: copyMode ? undefined : blur,
            mask: true
        }), primitives);
        // A rebuilt filter lost its map; put back the current one, which may have been drawn before the filter existed
        const image = filter.querySelector('feImage');
        const map = shownMap();
        if (image && !image.getAttribute('href') && map) image.setAttribute('href', map);
        if (copyLayer) {
            copyBlur = framed && blur < WEBKIT_MIN_BLUR ? 0 : blur;
            applyCopyFilter();
        }
        // Copy what's behind the group into the layer and keep it aligned
        if (copyLayer && !detachCopy) {
            detachCopy = attachBackdropCopy({
                wrapper: root,
                container: layer,
                layer: copyLayer,
                filter: framed ? filter : null,
                ownContent: false,
                bounds: membersBounds,
                area: framed ? ()=>area : undefined
            });
        }
    };
    // Where the members are, in viewport pixels: the part of the backdrop the copy has to cover
    const membersBounds = ()=>{
        const origin = layer.getBoundingClientRect();
        if (!rects.length) return new DOMRect(origin.left + origin.width / 2, origin.top + origin.height / 2, 0, 0);
        const reach = bezel * Math.abs(current.depth ?? 1) + 8;
        const x0 = Math.min(...rects.map((r)=>r.x - r.width / 2)) - reach;
        const y0 = Math.min(...rects.map((r)=>r.y - r.height / 2)) - reach;
        const x1 = Math.max(...rects.map((r)=>r.x + r.width / 2)) + reach;
        const y1 = Math.max(...rects.map((r)=>r.y + r.height / 2)) + reach;
        return new DOMRect(origin.left + x0, origin.top + y0, x1 - x0, y1 - y0);
    };
    const look = ()=>{
        const specular = current.specular ?? 0.5;
        const s = specular === false ? 0 : Math.min(Math.max(specular, 0), 1);
        return {
            tint: 0.06,
            rim: 0.35 + s * 1.1,
            glow: 0.4 * s,
            shadow: 0.2,
            sheen: 0.25 * s,
            rimWidth: 1.4
        };
    };
    const tick = ()=>{
        raf = requestAnimationFrame(tick);
        if (!visible || destroyed) return;
        resize();
        if (!size.width || !size.height) return;
        const origin = layer.getBoundingClientRect();
        rects = measure(origin);
        const nextShape = rects.map((r)=>`${r.x.toFixed(1)},${r.y.toFixed(1)},${r.width.toFixed(1)},${r.height.toFixed(1)},${r.radius.toFixed(1)}`).join(';') + `|${current.smooth ?? 24}`;
        const light = lightPoint(current.light, origin, size.width, size.height);
        const specular = current.specular;
        // The light as direction and distance from the glass, coarsely: a pointer moving a pixel shouldn't re-shade
        const lx = light.x - size.width / 2;
        const ly = light.y - size.height / 2;
        const lightKey = `${Math.round(Math.atan2(ly, lx) * 180 / Math.PI / 2)},${Math.round(Math.log2(Math.hypot(lx, ly) + 1) * 3)}`;
        const nextShade = `${nextShape}|${lightKey}|${specular}`;
        if (nextShape !== shapeKey) {
            shapeKey = nextShape;
            bezel = rects.length ? Math.max(1, Math.min(...rects.map((r)=>Math.min(r.width, r.height) / 2 * BEZEL_RATIO))) : 1;
            field.sample(rects, current.smooth ?? 24);
            // Only the area around the members is filtered; the rest of the layer costs nothing on the GPU
            let crop;
            let nextArea = area;
            let nextRegion = region;
            if (rects.length) {
                const reach = bezel * Math.abs(current.depth ?? 1) + 24;
                const x0 = Math.max(0, Math.floor((Math.min(...rects.map((r)=>r.x - r.width / 2)) - reach) / REGION_STEP) * REGION_STEP);
                const y0 = Math.max(0, Math.floor((Math.min(...rects.map((r)=>r.y - r.height / 2)) - reach) / REGION_STEP) * REGION_STEP);
                const x1 = Math.min(size.width, Math.ceil((Math.max(...rects.map((r)=>r.x + r.width / 2)) + reach) / REGION_STEP) * REGION_STEP);
                const y1 = Math.min(size.height, Math.ceil((Math.max(...rects.map((r)=>r.y + r.height / 2)) + reach) / REGION_STEP) * REGION_STEP);
                if (framed) {
                    // WebKit filters on the CPU and its filter region has to be the whole frame, so the primitives are cut
                    // down to the members instead, with the map cropped to the same cells
                    const cw = size.width / field.cols;
                    const ch = size.height / field.rows;
                    crop = [
                        Math.floor(x0 / cw),
                        Math.floor(y0 / ch),
                        Math.ceil(x1 / cw),
                        Math.ceil(y1 / ch)
                    ];
                    crop[2] = Math.max(crop[0] + 1, Math.min(field.cols, crop[2]));
                    crop[3] = Math.max(crop[1] + 1, Math.min(field.rows, crop[3]));
                    nextArea = {
                        x: crop[0] * cw,
                        y: crop[1] * ch,
                        width: (crop[2] - crop[0]) * cw,
                        height: (crop[3] - crop[1]) * ch
                    };
                } else {
                    nextRegion = `${x0},${y0},${Math.max(1, x1 - x0)},${Math.max(1, y1 - y0)}`;
                }
            } else if (framed) {
                crop = [
                    0,
                    0,
                    1,
                    1
                ];
                nextArea = {
                    x: 0,
                    y: 0,
                    width: size.width / field.cols,
                    height: size.height / field.rows
                };
            }
            const url = field.draw(bezel, crop);
            urls.push(url);
            // The filter gets the map once it has loaded, together with what it covers (see maps)
            if (framed) areas.set(url, nextArea);
            else regions.set(url, nextRegion);
            maps.request(url);
            // Keep the map on screen, and the ones after it that may still be loading
            while(urls.length > 3 && urls[0] !== shownMap()){
                const old = urls.shift();
                areas.delete(old);
                regions.delete(old);
                URL.revokeObjectURL(old);
            }
        }
        writeFilter();
        if (nextShade !== shadeKey) {
            shadeKey = nextShade;
            const gl = Highlights.shared();
            if (gl) {
                const grid = field.pack(packed);
                packed = grid.data;
                // The sampled part of the grid already covers the members plus their shadow; shade only that
                const [c0, r0, c1, r1] = field.region;
                const toCanvas = ratio / field.scale;
                const x = Math.max(0, Math.floor(c0 * toCanvas));
                const y = Math.max(0, Math.floor(r0 * toCanvas));
                const area = {
                    x,
                    y,
                    width: Math.max(0, Math.min(canvas.width, Math.ceil((c1 + 1) * toCanvas)) - x),
                    height: Math.max(0, Math.min(canvas.height, Math.ceil((r1 + 1) * toCanvas)) - y)
                };
                // Clear where the glass was last frame too, so nothing is left behind as it moves
                const clear = shaded ? {
                    x: Math.min(shaded.x, area.x),
                    y: Math.min(shaded.y, area.y),
                    width: Math.max(shaded.x + shaded.width, area.x + area.width) - Math.min(shaded.x, area.x),
                    height: Math.max(shaded.y + shaded.height, area.y + area.height) - Math.min(shaded.y, area.y)
                } : {
                    x: 0,
                    y: 0,
                    width: canvas.width,
                    height: canvas.height
                };
                gl.draw({
                    look: look(),
                    light,
                    bezel
                }, grid, field.scale, ratio, canvas, area, clear);
                shaded = area;
            }
        }
    };
    const observer = new IntersectionObserver(([entry])=>visible = entry.isIntersecting, {
        rootMargin: '100px'
    });
    observer.observe(root);
    // The group re-checks the light every frame anyway; subscribing only keeps the shared pointer listener running
    const followPointer = ()=>{};
    let unwatch = current.light === 'pointer' ? watchPointer(followPointer) : null;
    raf = requestAnimationFrame(tick);
    return {
        id,
        add (element, options) {
            members.set(element, memberSettings(options));
            shapeKey = '';
            return {
                update (next) {
                    if (!members.has(element)) return;
                    members.set(element, memberSettings(next));
                    shapeKey = '';
                },
                remove () {
                    members.delete(element);
                    shapeKey = '';
                }
            };
        },
        update (options) {
            const next = {
                ...current,
                ...options
            };
            if (Object.keys(next).every((key)=>next[key] === current[key])) return;
            const wasPointer = current.light === 'pointer';
            current = next;
            if (current.light === 'pointer' && !wasPointer) unwatch = watchPointer(followPointer);
            if (current.light !== 'pointer' && wasPointer) {
                unwatch?.();
                unwatch = null;
            }
            place();
            shapeKey = shadeKey = '';
        },
        destroy () {
            destroyed = true;
            cancelAnimationFrame(raf);
            observer.disconnect();
            unwatch?.();
            detachCopy?.();
            layer.remove();
            canvas.remove();
            svg.remove();
            urls.forEach((url)=>URL.revokeObjectURL(url));
            root.removeAttribute('data-vaso-group');
        }
    };
}

export { createGlass, createGlassGroup, initialGlassStyle, resolveOutset, getSvgBackdropSupport as supportsBackdropRefraction };
