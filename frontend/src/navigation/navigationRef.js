import { createNavigationContainerRef } from '@react-navigation/native';

// Lets code outside a screen (e.g. global banners) navigate.
export const navigationRef = createNavigationContainerRef();

export default navigationRef;
