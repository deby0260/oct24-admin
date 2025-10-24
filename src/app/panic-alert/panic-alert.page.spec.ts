import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PanicAlertPage } from './panic-alert.page';

describe('PanicAlertPage', () => {
  let component: PanicAlertPage;
  let fixture: ComponentFixture<PanicAlertPage>;

  beforeEach(() => {
    fixture = TestBed.createComponent(PanicAlertPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
