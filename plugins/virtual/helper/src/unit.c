// The only connection to the instrument is AudioUnitRender into caller memory.
#include <AudioToolbox/AudioToolbox.h>
#include <math.h>
#include <stdlib.h>

static void copy_name(CFStringRef name, char *out) {
    if (name && !CFStringGetCString(name, out, 256, kCFStringEncodingUTF8))
        out[0] = 0;
}

AudioComponent next_unit(AudioComponent previous, UInt32 *subtype, UInt32 *maker, char *name) {
    AudioComponentDescription desc = { kAudioUnitType_MusicDevice, 0, 0, 0, 0 };
    AudioComponent c;
    while ((c = AudioComponentFindNext(previous, &desc))) {
        previous = c;
        AudioComponentDescription info;
        if (AudioComponentGetDescription(c, &info) ||
            (info.componentFlags & kAudioComponentFlag_RequiresAsyncInstantiation)) continue;
        *subtype = info.componentSubType;
        *maker = info.componentManufacturer;
        CFStringRef label = NULL;
        if (!AudioComponentCopyName(c, &label) && label) {
            copy_name(label, name);
            CFRelease(label);
        }
        return c;
    }
    return NULL;
}

OSStatus open_unit(AudioComponent c, AudioUnit *unit, double rate, UInt32 frames) {
    OSStatus status = AudioComponentInstanceNew(c, unit);
    if (status) return status;
    AudioStreamBasicDescription format = {
        rate, kAudioFormatLinearPCM, kAudioFormatFlagsNativeFloatPacked | kAudioFormatFlagIsNonInterleaved,
        sizeof(float), 1, sizeof(float), 2, 32, 0
    };
    status = AudioUnitSetProperty(*unit, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Output,
                                  0, &format, sizeof(format));
    if (!status)
        status = AudioUnitSetProperty(*unit, kAudioUnitProperty_MaximumFramesPerSlice,
                                      kAudioUnitScope_Global, 0, &frames, sizeof(frames));
    if (!status) status = AudioUnitInitialize(*unit);
    if (status) AudioComponentInstanceDispose(*unit);
    return status;
}

void close_unit(AudioUnit unit) {
    AudioUnitUninitialize(unit);
    AudioComponentInstanceDispose(unit);
}

typedef struct {
    UInt32 id;
    float min, max, initial;
    char name[256];
} Control;

UInt32 unit_controls(AudioUnit unit, Control *controls, UInt32 capacity) {
    UInt32 size = 0;
    if (AudioUnitGetPropertyInfo(unit, kAudioUnitProperty_ParameterList, kAudioUnitScope_Global,
                                 0, &size, NULL) || !size || size > 1024*1024) return 0;
    UInt32 *ids = malloc(size);
    if (!ids) return 0;
    UInt32 count = 0;
    if (!AudioUnitGetProperty(unit, kAudioUnitProperty_ParameterList, kAudioUnitScope_Global,
                              0, ids, &size)) {
        for (UInt32 i = 0; i < size / sizeof(*ids) && count < capacity; ++i) {
            AudioUnitParameterInfo p = {0};
            UInt32 bytes = sizeof(p);
            if (AudioUnitGetProperty(unit, kAudioUnitProperty_ParameterInfo, kAudioUnitScope_Global,
                                     ids[i], &p, &bytes)) continue;
            if ((p.flags & kAudioUnitParameterFlag_IsWritable) &&
                !(p.flags & kAudioUnitParameterFlag_NonRealTime) &&
                isfinite(p.minValue) && isfinite(p.maxValue) && isfinite(p.defaultValue) &&
                p.maxValue > p.minValue) {
                Control *control = controls + count++;
                control->id = ids[i];
                control->min = p.minValue;
                control->max = p.maxValue;
                control->initial = p.defaultValue;
                if (p.flags & kAudioUnitParameterFlag_HasCFNameString)
                    copy_name(p.cfNameString, control->name);
                else
                    memcpy(control->name, p.name, sizeof(p.name));
            }
            if ((p.flags & kAudioUnitParameterFlag_CFNameRelease) && p.cfNameString)
                CFRelease(p.cfNameString);
        }
    }
    free(ids);
    return count;
}

OSStatus render_unit(AudioUnit unit, double frame, UInt32 frames, float *left, float *right) {
    AudioTimeStamp time = { .mSampleTime = frame, .mFlags = kAudioTimeStampSampleTimeValid };
    UInt32 bytes = frames * sizeof(float);
    struct { UInt32 count; AudioBuffer buffers[2]; } list = {
        2, {{1, bytes, left}, {1, bytes, right}}
    };
    AudioUnitRenderActionFlags flags = 0;
    return AudioUnitRender(unit, &flags, &time, 0, frames, (AudioBufferList *)&list);
}

OSStatus restore_unit(AudioUnit unit, const UInt8 *bytes, UInt32 size) {
    CFDataRef data = CFDataCreate(NULL, bytes, size);
    if (!data) return -1;
    CFPropertyListRef state = CFPropertyListCreateWithData(NULL, data, 0, NULL, NULL);
    CFRelease(data);
    if (!state) return -1;
    OSStatus status = -1;
    if (CFGetTypeID(state) == CFDictionaryGetTypeID())
        status = AudioUnitSetProperty(unit, kAudioUnitProperty_ClassInfo, 0, 0, &state, sizeof(state));
    CFRelease(state);
    return status;
}

CFDataRef save_unit(AudioUnit unit) {
    CFPropertyListRef state = NULL;
    UInt32 size = sizeof(state);
    if (AudioUnitGetProperty(unit, kAudioUnitProperty_ClassInfo, 0, 0, &state, &size) || !state)
        return NULL;
    CFDataRef data = CFPropertyListCreateData(NULL, state, kCFPropertyListBinaryFormat_v1_0, 0, NULL);
    CFRelease(state);
    return data;
}
