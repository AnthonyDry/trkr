#import <Cocoa/Cocoa.h>
#import <AudioUnit/AUCocoaUIView.h>
#import <AudioToolbox/AudioToolbox.h>

// This helper owns one window. Keep its NSView alive until the plugin detaches.
static NSWindow *window;
static id<AUCocoaUIBase> factory;

void editor_init(void) {
    // The live helper renders even when its window is hidden or unfocused.
    static id activity;
    const char *mode = getenv("TRKR_LIVE_AU");
    bool live = mode && !strcmp(mode, "1");
    if (live && !activity) {
        activity = [NSProcessInfo.processInfo beginActivityWithOptions:
            NSActivityUserInitiatedAllowingIdleSystemSleep | NSActivityLatencyCritical
            reason:@"Processing tracker audio"];
    }
    [NSApplication sharedApplication];
    [NSApp setActivationPolicy:live ? NSApplicationActivationPolicyAccessory : NSApplicationActivationPolicyRegular];
    [NSApp finishLaunching];
}

void *editor_parent(int width, int height) {
    window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,width,height)
        styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable
        backing:NSBackingStoreBuffered defer:NO];
    window.releasedWhenClosed = NO;
    window.title = @"trkr — Virtual";
    return (__bridge void *)window.contentView;
}

void editor_show(void) {
    [window center];
    [window makeKeyAndOrderFront:nil];
#ifdef TRKR_EDITOR_SMOKE
    [window performSelector:@selector(close) withObject:nil afterDelay:0.2];
#else
    [NSApp activateIgnoringOtherApps:YES];
#endif
}

void editor_resize(int width, int height) {
    [window setContentSize:NSMakeSize(width,height)];
}

bool editor_tick(void) {
    @autoreleasepool {
        NSEvent *event = [NSApp nextEventMatchingMask:NSEventMaskAny
            untilDate:[NSDate dateWithTimeIntervalSinceNow:0.016]
            inMode:NSDefaultRunLoopMode dequeue:YES];
        if (event) [NSApp sendEvent:event];
        [NSApp updateWindows];
        return window.visible;
    }
}

bool unit_editor(AudioUnit unit) {
    UInt32 size = 0;
    if (AudioUnitGetPropertyInfo(unit, kAudioUnitProperty_CocoaUI, 0, 0, &size, NULL)
        || size < sizeof(AudioUnitCocoaViewInfo) || size > 65536) return false;
    AudioUnitCocoaViewInfo *info = calloc(1, size);
    if (!info) return false;
    NSView *view = nil;
    if (!AudioUnitGetProperty(unit, kAudioUnitProperty_CocoaUI, 0, 0, info, &size)) {
        NSBundle *bundle = [NSBundle bundleWithURL:(__bridge NSURL *)info->mCocoaAUViewBundleLocation];
        CFRelease(info->mCocoaAUViewBundleLocation);
        size_t count = (size - offsetof(AudioUnitCocoaViewInfo, mCocoaAUViewClass)) / sizeof(CFStringRef);
        for (size_t i = 0; i < count; ++i) {
            NSString *name = CFBridgingRelease(info->mCocoaAUViewClass[i]);
            if (view) continue;
            Class cls = [bundle classNamed:name];
            if ([cls conformsToProtocol:@protocol(AUCocoaUIBase)]) {
                factory = [[cls alloc] init];
                view = [factory uiViewForAudioUnit:unit withSize:NSMakeSize(800,500)];
            }
        }
    }
    free(info);
    if (!view) return false;
    editor_parent(view.frame.size.width, view.frame.size.height);
    window.contentView = view;
    editor_show();
#ifdef TRKR_EDITOR_SMOKE
    // Exercise a native gain edit on the same AU while a note is held.
    if (getenv("TRKR_LIVE_AU") && !strcmp(getenv("TRKR_LIVE_AU"), "1")) {
        AudioUnitSetParameter(unit, 900, kAudioUnitScope_Global, 0, -48, 0);
    }
#endif
    while (editor_tick()) {}
    window.contentView = nil;
    factory = nil;
    return true;
}
