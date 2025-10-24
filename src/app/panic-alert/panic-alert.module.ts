import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { IonicModule } from '@ionic/angular';

import { PanicAlertPageRoutingModule } from './panic-alert-routing.module';

import { PanicAlertPage } from './panic-alert.page';
import { SharedModule } from '../shared/shared.module';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    PanicAlertPageRoutingModule,
    SharedModule
  ],
  declarations: [PanicAlertPage]
})
export class PanicAlertPageModule {}
