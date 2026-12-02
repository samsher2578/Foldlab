import { BUILT_IN_DEVICES } from './profiles';
import type { DeviceProfile } from './types';

/** Built-in profiles followed by the user's custom devices (the single list the picker and search use). */
export const allDevices = (custom: DeviceProfile[]): DeviceProfile[] => [...BUILT_IN_DEVICES, ...custom];
