import 'react-native-gesture-handler';
import './global.css';
import React from 'react';
import { AppRegistry } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import App from './src/App';

function Root() {
  return <GestureHandlerRootView style={{ flex: 1 }}><App /></GestureHandlerRootView>;
}

AppRegistry.registerComponent('BorderLedger', () => Root);
